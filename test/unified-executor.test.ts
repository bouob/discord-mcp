import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutomationManager } from '../src/core/AutomationManager.js';
import { UnifiedExecutor } from '../src/core/UnifiedExecutor.js';

/** Real AutomationManager and schemas; only the Discord calls are recorded instead of sent. */
function setup() {
  const calls: { method: string; args: unknown[] }[] = [];
  const service = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ method, args });
      return 'ok';
    }
  });
  const manager = new AutomationManager(service as ConstructorParameters<typeof AutomationManager>[0]);
  return { calls, executor: new UnifiedExecutor(manager) };
}

type Case = [name: string, params: Record<string, unknown>, method: string, args: unknown[]];

const ACTIONS: Case[] = [
  ['message.send', { channelId: 'c', content: 'hi' }, 'sendMessage', ['c', 'hi', undefined]],
  ['message.send', { channelId: 'c', text: 'hi' }, 'sendMessage', ['c', 'hi', undefined]],
  ['message.send', { channelId: 'c', message: 'hi' }, 'sendMessage', ['c', 'hi', undefined]],
  ['message.edit', { channelId: 'c', messageId: 'm', content: 'new' }, 'editMessage', ['c', 'm', 'new']],
  ['message.edit', { channelId: 'c', messageId: 'm', text: 'new' }, 'editMessage', ['c', 'm', 'new']],
  ['message.edit', { channelId: 'c', messageId: 'm', message: 'new' }, 'editMessage', ['c', 'm', 'new']],
  ['message.edit', { channelId: 'c', messageId: 'm', newMessage: 'new' }, 'editMessage', ['c', 'm', 'new']],
  ['dm.send', { userId: 'u', content: 'hi' }, 'sendPrivateMessage', ['u', 'hi']],
  ['dm.edit', { userId: 'u', messageId: 'm', content: 'new' }, 'editPrivateMessage', ['u', 'm', 'new']],
  ['webhook.send', { webhookUrl: 'w', content: 'hi' }, 'sendWebhookMessage', ['w', 'hi']],
  ['voice.speak', { guildId: 'g', text: 'hi' }, 'speakText', ['g', 'hi', undefined]],
  ['voice.speak', { guildId: 'g', content: 'hi' }, 'speakText', ['g', 'hi', undefined]],
  ['voice.set_volume', { guildId: 'g', volume: 40 }, 'setVolume', ['g', 40]],
  ['channel.set_position', { guildId: 'g', channelId: 'c', position: 3 }, 'setChannelPosition', ['g', 'c', 3]],
  ['member.search', { guildId: 'g', query: 'bo', limit: 5 }, 'searchMembers', ['g', 'bo', 5]],
  ['file.upload', { channelId: 'c', filePath: 'f', content: 'hi' }, 'uploadFile', ['c', 'f', undefined, 'hi']],
  ['interactive.send_button', { channelId: 'c', content: 'hi', buttons: [] }, 'sendButton', ['c', 'hi', []]],
  ['analytics.get_history', { channelId: 'c', limit: 7 }, 'getMessageHistory', ['c', 7, undefined, undefined]],
  ['analytics.export_chat', { channelId: 'c', format: 'JSON', limit: 7 }, 'exportChatLog', ['c', 'JSON', 7, undefined]]
];

const QUERIES: Case[] = [
  ['messages', { channelId: 'c', limit: 10 }, 'readMessages', ['c', '10']],
  ['messages', { channelId: 'c', count: 10 }, 'readMessages', ['c', '10']],
  ['dm_messages', { userId: 'u', limit: 10 }, 'readPrivateMessages', ['u', '10']],
  ['members', { guildId: 'g', limit: 10 }, 'getMembers', ['g', 10, undefined]],
  ['members', { guildId: 'g', limit: '10' }, 'getMembers', ['g', 10, undefined]],
  ['message_history', { channelId: 'c', limit: 10 }, 'getMessageHistory', ['c', 10, undefined, undefined]],
  ['message_history', { channelId: 'c', count: 10 }, 'getMessageHistory', ['c', 10, undefined, undefined]]
];

for (const [name, params, method, args] of ACTIONS) {
  test(`${name} passes ${Object.keys(params).join(', ')}`, async () => {
    const { calls, executor } = setup();
    const [operation, action] = name.split('.');
    const result = await executor.execute({ operation, action, params });
    assert.equal(result.error, undefined);
    assert.deepEqual(calls, [{ method, args }]);
  });
}

for (const [resource, filters, method, args] of QUERIES) {
  test(`query ${resource} passes ${Object.keys(filters).join(', ')}`, async () => {
    const { calls, executor } = setup();
    const result = await executor.query({ resource, filters });
    assert.equal(result.error, undefined);
    assert.deepEqual(calls, [{ method, args }]);
  });
}

test('query passes a top-level limit', async () => {
  const { calls, executor } = setup();
  await executor.query({ resource: 'members', filters: { guildId: 'g' }, limit: 10 });
  assert.deepEqual(calls, [{ method: 'getMembers', args: ['g', 10, undefined] }]);
});
