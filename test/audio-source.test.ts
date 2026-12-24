import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StreamType } from '@discordjs/voice';
import { isAudioContainer, loadAudio, opusInputType } from '../src/audio-source.js';

const ogg = Buffer.from('OggS\0\x02rest-of-pageOpusHead\x01\x02', 'latin1');

test('Ogg/WebM carrying Opus skip ffmpeg; other audio goes through it', () => {
  assert.equal(opusInputType(ogg), StreamType.OggOpus);
  assert.equal(opusInputType(Buffer.from('OggS\0\x02page\x01vorbis', 'latin1')), StreamType.Arbitrary);
  assert.equal(opusInputType(Buffer.from('\x1a\x45\xdf\xa3....webmA_OPUS', 'latin1')), StreamType.WebmOpus);
  assert.equal(opusInputType(Buffer.from('\x1a\x45\xdf\xa3....webmA_VORBIS', 'latin1')), StreamType.Arbitrary);
  assert.equal(opusInputType(Buffer.from('ID3\x04\0\0', 'latin1')), StreamType.Arbitrary);
});

test('known audio containers are recognised by their magic bytes', () => {
  const samples = {
    ogg,
    mp3Id3: Buffer.from('ID3\x04\0\0', 'latin1'),
    mp3Frame: Buffer.from([0xff, 0xfb, 0x90, 0x00]),
    wav: Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'),
    flac: Buffer.from('fLaC\0\0\0\x22', 'latin1'),
    webm: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]),
    m4a: Buffer.from('\0\0\0\x20ftypM4A ', 'latin1'),
  };
  for (const [name, buf] of Object.entries(samples)) assert.equal(isAudioContainer(buf), true, name);
});

test('playlists, text and other files are not audio', () => {
  for (const text of ['#EXTM3U\n#EXTINF:-1,\nhttp://169.254.169.254/', 'ffconcat version 1.0\nfile /etc/passwd', '<html>', 'RIFF\0\0\0\0AVI ']) {
    assert.equal(isAudioContainer(Buffer.from(text, 'latin1')), false, text.slice(0, 12));
  }
  assert.equal(isAudioContainer(Buffer.alloc(0)), false);
});

test('loadAudio refuses blocked URLs and local files without an upload directory', async () => {
  await assert.rejects(loadAudio('http://169.254.169.254/latest/meta-data/', undefined), /Blocked address/);
  await assert.rejects(loadAudio('http://localhost:7432/', undefined), /Blocked address/);
  await assert.rejects(loadAudio('C:/Windows/win.ini', undefined), /disabled/);
});

test('loadAudio streams audio from the upload directory and rejects non-audio files there', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'discord-mcp-audio-'));
  try {
    fs.writeFileSync(path.join(dir, 'clip.ogg'), ogg);
    fs.writeFileSync(path.join(dir, 'list.m3u8'), '#EXTM3U\nhttp://127.0.0.1/secret\n');
    const { stream, type } = await loadAudio('clip.ogg', dir);
    assert.equal(type, StreamType.OggOpus);
    assert.equal(stream.readableObjectMode, false, 'the Ogg demuxer needs a byte stream');
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    assert.deepEqual(Buffer.concat(chunks), ogg);
    await assert.rejects(loadAudio('list.m3u8', dir), /Not a supported audio file/);
    await assert.rejects(loadAudio('../outside.ogg', dir), /not found|outside/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
