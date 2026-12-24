// voice.play input. A string handed to @discordjs/voice becomes `ffmpeg -i <string>`, and ffmpeg opens any URL or
// local path it is given (http, file, concat, ...). Audio is loaded here through the upload guards instead and
// passed as a stream, and only known audio containers are accepted so a playlist cannot make ffmpeg fetch more.
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { StreamType } from '@discordjs/voice';
import { resolveUploadSource } from './upload-path.js';
import type { RemoteFileOptions } from './remote-file.js';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const startsWith = (buf: Buffer, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

export function isAudioContainer(buf: Buffer): boolean {
  return startsWith(buf, [0x4f, 0x67, 0x67, 0x53]) // OggS (Ogg Opus / Vorbis)
    || startsWith(buf, [0x49, 0x44, 0x33]) // ID3-tagged MP3
    || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) // MPEG audio / ADTS frame sync
    || (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x41, 0x56, 0x45], 8)) // RIFF....WAVE
    || startsWith(buf, [0x66, 0x4c, 0x61, 0x43]) // fLaC
    || startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3]) // EBML (WebM / Matroska)
    || startsWith(buf, [0x66, 0x74, 0x79, 0x70], 4); // ....ftyp (MP4 / M4A)
}

/**
 * Ogg or WebM that already carries Opus plays without ffmpeg or an encoder. Decided from the bytes because
 * demuxProbe fails ("stream.push() after EOF") when the whole file arrives in one chunk.
 */
export function opusInputType(buf: Buffer): StreamType {
  const head = buf.subarray(0, 4096);
  if (startsWith(buf, [0x4f, 0x67, 0x67, 0x53]) && head.includes('OpusHead')) return StreamType.OggOpus;
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3]) && head.includes('A_OPUS')) return StreamType.WebmOpus;
  return StreamType.Arbitrary;
}

export interface LoadedAudio {
  stream: Readable;
  type: StreamType;
}

/** Loads audio from an http(s) URL or a file inside the upload directory and returns a byte stream and its type. */
export async function loadAudio(input: string, uploadDir: string | undefined, remoteOptions?: RemoteFileOptions): Promise<LoadedAudio> {
  const source = await resolveUploadSource(input, uploadDir, { maxBytes: MAX_AUDIO_BYTES, ...remoteOptions });
  let data: Buffer;
  if (typeof source.data === 'string') {
    if (fs.statSync(source.data).size > MAX_AUDIO_BYTES) throw new Error(`Audio file larger than ${MAX_AUDIO_BYTES} bytes`);
    data = fs.readFileSync(source.data);
  } else {
    data = source.data;
  }
  if (!isAudioContainer(data)) {
    throw new Error('Not a supported audio file (expected Ogg, MP3, WAV, FLAC, WebM or MP4/M4A)');
  }
  // A byte stream: the Ogg/WebM demuxers expect bytes, and Readable.from produces object mode by default.
  return { stream: Readable.from(data, { objectMode: false }), type: opusInputType(data) };
}
