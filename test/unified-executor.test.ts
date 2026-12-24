import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutomationManager } from '../src/core/AutomationManager.js';
import { PARAMETER_ORDERS, UnifiedExecutor } from '../src/core/UnifiedExecutor.js';
import {
  CHANNEL_CREATE_METHODS,
  OPERATION_MAPPINGS,
  QUERY_MAPPINGS,
  resolveAction
} from '../src/core/ActionMappings.js';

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
  ['analytics.export_chat', { channelId: 'c', format: 'JSON', limit: 7 }, 'exportChatLog', ['c', 'JSON', 7, undefined]],

  ['moderation.ban', { userId: 'u' }, 'banMember', [undefined, 'u', undefined, undefined]],
  ['moderation.ban', { reason: 'r', userId: 'u', guildId: 'g' }, 'banMember', ['g', 'u', 'r', undefined]],
  ['moderation.ban', { deleteMessageSeconds: 3600, userId: 'u' }, 'banMember', [undefined, 'u', undefined, 3600]],
  ['moderation.unban', { reason: 'r', userId: 'u' }, 'unbanMember', [undefined, 'u', 'r']],
  ['moderation.kick', { reason: 'r', userId: 'u' }, 'kickMember', [undefined, 'u', 'r']],
  ['moderation.kick', { reason: 'r', userId: 'u', guildId: 'g' }, 'kickMember', ['g', 'u', 'r']],
  ['moderation.timeout', { reason: 'r', minutes: 10, userId: 'u' }, 'timeoutMember', [undefined, 'u', 10, 'r']],
  ['moderation.timeout', { minutes: 10, userId: 'u', guildId: 'g' }, 'timeoutMember', ['g', 'u', 10, undefined]],
  ['moderation.remove_timeout', { reason: 'r', userId: 'u' }, 'removeTimeout', [undefined, 'u', 'r']],

  ['thread.create', { channelId: 'c', name: 'n' }, 'createThread', ['c', 'n', undefined, undefined]],
  ['thread.create', { channelId: 'c', name: 'n', messageId: 'm' }, 'createThread', ['c', 'n', undefined, 'm']],
  ['thread.create', { messageId: 'm', name: 'n', autoArchiveDuration: 60, channelId: 'c' }, 'createThread', ['c', 'n', 60, 'm']],
  ['thread.archive', { reason: 'r', threadId: 't' }, 'archiveThread', ['t', 'r']],
  ['thread.join', { threadId: 't' }, 'joinThread', ['t']],

  ['channel.edit', { channelId: 'c', name: 'new' }, 'editChannelAdvanced', [undefined, 'c', {
    name: 'new', topic: undefined, slowmode: undefined, userLimit: undefined,
    bitrate: undefined, isPrivate: undefined, allowedRoles: undefined, categoryId: undefined
  }]],
  ['channel.create', { type: 'forum', name: 'n', topic: 't' }, 'createForumChannel', [undefined, 'n', undefined, {
    topic: 't', slowmode: undefined, defaultReactionEmoji: undefined, isPrivate: undefined, allowedRoles: undefined
  }]],
  ['channel.create', { type: 'announcement', name: 'n', slowmode: 5 }, 'createAnnouncementChannel', [undefined, 'n', undefined, {
    topic: undefined, slowmode: 5, isPrivate: undefined, allowedRoles: undefined
  }]],
  ['channel.create', { type: 'stage', name: 'n', bitrate: 64000 }, 'createStageChannel', [undefined, 'n', undefined, {
    topic: undefined, bitrate: 64000, isPrivate: undefined, allowedRoles: undefined
  }]],
  ['channel.create', { type: 'text', name: 'n' }, 'createTextChannel', [undefined, 'n', undefined]],
  ['channel.set_private', { channelId: 'c', isPrivate: true, allowedMembers: ['u'] }, 'setChannelPrivate', [undefined, 'c', {
    isPrivate: true, allowedRoles: undefined, allowedMembers: ['u'], syncToCategory: undefined
  }]],
  ['category.set_private', { categoryId: 'k', isPrivate: true, applyToChannels: true }, 'setCategoryPrivate', [undefined, 'k', {
    isPrivate: true, allowedRoles: undefined, allowedMembers: undefined, applyToChannels: true
  }]],
  ['interactive.send_select_menu', { channelId: 'c', customId: 'id', options: [{ label: 'A', value: 'a' }] },
    'sendSelectMenu', ['c', undefined, 'id', undefined, undefined, undefined, [{ label: 'A', value: 'a' }]]]
];

const QUERIES: Case[] = [
  ['messages', { channelId: 'c', limit: 10 }, 'readMessages', ['c', '10']],
  ['messages', { channelId: 'c', count: 10 }, 'readMessages', ['c', '10']],
  ['dm_messages', { userId: 'u', limit: 10 }, 'readPrivateMessages', ['u', '10']],
  ['members', { guildId: 'g', limit: 10 }, 'getMembers', ['g', 10, undefined]],
  ['members', { guildId: 'g', limit: '10' }, 'getMembers', ['g', 10, undefined]],
  ['message_history', { channelId: 'c', limit: 10 }, 'getMessageHistory', ['c', 10, undefined, undefined]],
  ['message_history', { channelId: 'c', count: 10 }, 'getMessageHistory', ['c', 10, undefined, undefined]],
  ['audit_logs', { limit: 5 }, 'getAuditLogs', [undefined, 5]],
  ['bans', { guildId: 'g' }, 'getBans', ['g']],
  ['active_threads', {}, 'getActiveThreads', [undefined]]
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

for (const deleteMessageSeconds of [-1, 1.5, 604801]) {
  test(`moderation.ban rejects deleteMessageSeconds ${deleteMessageSeconds}`, async () => {
    const { calls, executor } = setup();
    const params = { userId: 'u', deleteMessageSeconds };
    const result = await executor.execute({ operation: 'moderation', action: 'ban', params });
    assert.equal(result.success, false);
    assert.match(result.error ?? '', /deleteMessageSeconds/);
    assert.deepEqual(calls, []);
  });
}

/** Where callers use another name than the method parameter */
const CALLER_NAMES: Record<string, Record<string, string>> = {
  sendMessage: { messageReference: 'message_reference' }
};

function parameterNames(method: string): string[] {
  const source = String((AutomationManager.prototype as unknown as Record<string, unknown>)[method]);
  const list = source.slice(source.indexOf('(') + 1, source.indexOf(')'));
  const names = list.split(',').map(name => name.trim()).filter(Boolean);
  for (const name of names) assert.match(name, /^\w+$/, `cannot read the parameters of ${method}`);
  return names;
}

/** Every method an action or query can reach, including each channel.create variant */
function reachableMethods(): string[] {
  const methods = new Set(Object.values(QUERY_MAPPINGS).map(query => query.method));
  for (const [operation, { actions }] of Object.entries(OPERATION_MAPPINGS)) {
    for (const action of Object.keys(actions)) {
      for (const type of Object.keys(CHANNEL_CREATE_METHODS)) {
        methods.add(resolveAction(operation, action, { type })!.method);
      }
    }
  }
  return [...methods];
}

for (const method of reachableMethods()) {
  test(`parameter order of ${method} matches AutomationManager`, () => {
    const expected = parameterNames(method).map(name => CALLER_NAMES[method]?.[name] ?? name);
    assert.deepEqual(PARAMETER_ORDERS[method], expected);
  });
}

test('a method without a parameter order is refused', async () => {
  const { calls, executor } = setup();
  const order = PARAMETER_ORDERS.getBans;
  delete PARAMETER_ORDERS.getBans;
  try {
    const result = await executor.query({ resource: 'bans', filters: { guildId: 'g' } });
    assert.match(result.error ?? '', /No parameter order defined for method 'getBans'/);
    assert.deepEqual(calls, []);
  } finally {
    PARAMETER_ORDERS.getBans = order;
  }
});

test('query passes a top-level limit', async () => {
  const { calls, executor } = setup();
  await executor.query({ resource: 'members', filters: { guildId: 'g' }, limit: 10 });
  assert.deepEqual(calls, [{ method: 'getMembers', args: ['g', 10, undefined] }]);
});
