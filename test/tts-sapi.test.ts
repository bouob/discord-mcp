import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SPEAK_CHARS, synthesizeSapi } from '../src/tts-sapi.js';
import { SpeakTextSchema } from '../src/types.js';

const onWindows = process.platform === 'win32';

test('speak text is validated before any process starts', async () => {
  assert.equal(SpeakTextSchema.safeParse({ guildId: '1', text: '' }).success, false);
  assert.equal(SpeakTextSchema.safeParse({ guildId: '1', text: 'x'.repeat(MAX_SPEAK_CHARS + 1) }).success, false);
  assert.equal(SpeakTextSchema.safeParse({ guildId: '1', text: '你好' }).success, true);
  if (onWindows) {
    await assert.rejects(synthesizeSapi('   '), /empty/);
    await assert.rejects(synthesizeSapi('x'.repeat(MAX_SPEAK_CHARS + 1)), /longer than/);
  }
});

test('voice.speak is refused off Windows', { skip: onWindows }, async () => {
  await assert.rejects(synthesizeSapi('hello'), /only available when the server runs on Windows/);
});

test('SAPI returns 48 kHz stereo PCM and treats script-like text as text', { skip: !onWindows, timeout: 60_000 }, async () => {
  const pcm = await synthesizeSapi("hi'; exit 3; $env:PATH \"", 'Microsoft Zira Desktop');
  assert.ok(pcm.length > 48_000, `expected audio, got ${pcm.length} bytes`);
  assert.equal(pcm.length % 4, 0, 'whole 16-bit stereo frames');
});

test('an unknown voice reports the installed voices', { skip: !onWindows, timeout: 60_000 }, async () => {
  await assert.rejects(synthesizeSapi('hi', 'No Such Voice'), /Voice not installed: No Such Voice\. Installed: .*Microsoft/);
});

test('the hybrid executor delivers voice.speak text and volume intact', async () => {
  const { UnifiedExecutor } = await import('../src/core/UnifiedExecutor.js');
  const calls: unknown[][] = [];
  const manager = {
    speakText: async (...args: unknown[]) => { calls.push(['speak', ...args]); return 'ok'; },
    setVolume: async (...args: unknown[]) => { calls.push(['volume', ...args]); return 'ok'; },
  };
  const exec = new UnifiedExecutor(manager as never);
  assert.equal((await exec.execute({ operation: 'voice', action: 'speak', params: { guildId: 'g', text: '你好', voice: 'V' } })).success, true);
  assert.equal((await exec.execute({ operation: 'voice', action: 'set_volume', params: { guildId: 'g', volume: 40 } })).success, true);
  assert.deepEqual(calls[0], ['speak', 'g', '你好', 'V']);
  assert.deepEqual(calls[1], ['volume', 'g', 40]);
  const { SetVolumeSchema } = await import('../src/types.js');
  assert.equal(SetVolumeSchema.parse({ guildId: 'g', volume: '40' }).volume, 40);
  assert.equal(SetVolumeSchema.safeParse({ guildId: 'g', volume: '150' }).success, false);
});
