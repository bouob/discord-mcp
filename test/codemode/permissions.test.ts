import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PermissionsBitField } from 'discord.js';
import {
  DANGEROUS_PERMISSIONS,
  createPermissionsHelper,
  hasDangerous,
  permissionBits,
  permissionNames,
} from '../../src/codemode/permissions.js';
import type { DiscordRequest, DiscordResponse, RestExecutor } from '../../src/codemode/types.js';

const helper = createPermissionsHelper(async () => ({ status: 200, data: null }));

test('names/bits round trip over every discord.js flag', () => {
  for (const [key, bit] of Object.entries(PermissionsBitField.Flags)) {
    const names = permissionNames(bit.toString());
    assert.equal(names.length, 1, `${key} should map to exactly one name, got ${names.join(',')}`);
    assert.equal(permissionBits(names), bit.toString(), key);
  }
});

test('every flag gets a distinct official-looking name', () => {
  const all = permissionNames(new PermissionsBitField(PermissionsBitField.All).bitfield.toString());
  assert.equal(new Set(all).size, all.length);
  for (const name of all) assert.match(name, /^[A-Z]+(_[A-Z0-9]+)*$/);
});

test('"8" is ADMINISTRATOR', () => {
  assert.deepEqual(permissionNames('8'), ['ADMINISTRATOR']);
  assert.deepEqual(helper.names('8'), ['ADMINISTRATOR']);
});

test('acronym and compound names match Discord official names', () => {
  const F = PermissionsBitField.Flags;
  const expected: Array<[bigint, string]> = [
    [F.Administrator, 'ADMINISTRATOR'],
    [F.ManageGuild, 'MANAGE_GUILD'],
    [F.SendTTSMessages, 'SEND_TTS_MESSAGES'],
    [F.UseVAD, 'USE_VAD'],
    [F.ManageGuildExpressions, 'MANAGE_GUILD_EXPRESSIONS'],
    [F.UseExternalSounds, 'USE_EXTERNAL_SOUNDS'],
    [F.CreateGuildExpressions, 'CREATE_GUILD_EXPRESSIONS'],
    [F.ViewCreatorMonetizationAnalytics, 'VIEW_CREATOR_MONETIZATION_ANALYTICS'],
    [F.UseEmbeddedActivities, 'USE_EMBEDDED_ACTIVITIES'],
    [F.SendVoiceMessages, 'SEND_VOICE_MESSAGES'],
    [F.SendPolls, 'SEND_POLLS'],
    [F.UseExternalApps, 'USE_EXTERNAL_APPS'],
    [F.ManageRoles, 'MANAGE_ROLES'],
    [F.ManageWebhooks, 'MANAGE_WEBHOOKS'],
    [F.CreateInstantInvite, 'CREATE_INSTANT_INVITE'],
    [F.ViewChannel, 'VIEW_CHANNEL'],
  ];
  for (const [bit, name] of expected) assert.deepEqual(permissionNames(bit.toString()), [name]);
});

test('bits() throws on an unknown name and mentions it', () => {
  assert.throws(() => permissionBits(['ADMINISTRATOR', 'NOT_A_PERM']), /NOT_A_PERM/);
});

test('bits() combines names', () => {
  const bits = permissionBits(['SEND_MESSAGES', 'VIEW_CHANNEL']);
  assert.deepEqual(permissionNames(bits).sort(), ['SEND_MESSAGES', 'VIEW_CHANNEL']);
});

test('hasDangerous', () => {
  assert.deepEqual(hasDangerous('8'), ['ADMINISTRATOR']);
  assert.deepEqual(hasDangerous(permissionBits(['MANAGE_ROLES', 'SEND_MESSAGES'])), ['MANAGE_ROLES']);
  assert.deepEqual(hasDangerous(permissionBits(['SEND_MESSAGES'])), []);
  assert.deepEqual(
    hasDangerous(permissionBits([...DANGEROUS_PERMISSIONS])).sort(),
    [...DANGEROUS_PERMISSIONS].sort(),
  );
});

// ---------------------------------------------------------------------------
// effective() (acceptance #14): Discord computes the permissions, one request per call
// ---------------------------------------------------------------------------

const GUILD = '100';
const USER = '5';
const CHANNEL = '900';
const THREAD = '901';
const b = (names: string[]) => permissionBits(names);

function makeRest() {
  const calls: DiscordRequest[] = [];
  const data: Record<string, unknown> = {
    [`/guilds/${GUILD}/permissions/member/${USER}`]: { permissions: b(['VIEW_CHANNEL', 'SEND_MESSAGES']) },
    [`/channels/${CHANNEL}/permissions/member/${USER}`]: { permissions: b(['VIEW_CHANNEL']) },
    [`/channels/${THREAD}/permissions/member/${USER}`]: { permissions: '0' },
    [`/channels/${CHANNEL}/permissions/member/6`]: {},
  };
  const rest: RestExecutor = async (req): Promise<DiscordResponse> => {
    calls.push(req);
    if (req.path in data) return { status: 200, data: data[req.path] };
    return { status: 404, data: { message: 'Unknown' } };
  };
  return { rest, calls };
}

async function effective(opts: { guildId: string; userId: string; channelId?: string }) {
  const { rest, calls } = makeRest();
  const names = await createPermissionsHelper(rest).effective(opts);
  return { names: [...names].sort(), calls: calls.map((c) => `${c.method} ${c.path}`) };
}

test('effective: without a channel asks for guild permissions', async () => {
  assert.deepEqual(await effective({ guildId: GUILD, userId: USER }), {
    names: ['SEND_MESSAGES', 'VIEW_CHANNEL'],
    calls: ['GET /guilds/100/permissions/member/5'],
  });
});

test('effective: a channel or thread is one request on that id', async () => {
  assert.deepEqual(await effective({ guildId: GUILD, userId: USER, channelId: CHANNEL }), {
    names: ['VIEW_CHANNEL'],
    calls: ['GET /channels/900/permissions/member/5'],
  });
  assert.deepEqual(await effective({ guildId: GUILD, userId: USER, channelId: THREAD }), {
    names: [],
    calls: ['GET /channels/901/permissions/member/5'],
  });
});

test('effective: non-2xx from Discord throws with status and message', async () => {
  const { rest } = makeRest();
  const helper_ = createPermissionsHelper(rest);
  await assert.rejects(helper_.effective({ guildId: GUILD, userId: '404' }), /404 on GET \/guilds\/100\/.*Unknown/);
  await assert.rejects(helper_.effective({ guildId: GUILD, userId: '404', channelId: CHANNEL }), /404.*Unknown/);
});

test('effective: a response without a bitfield throws instead of reporting no permissions', async () => {
  const { rest } = makeRest();
  await assert.rejects(
    createPermissionsHelper(rest).effective({ guildId: GUILD, userId: '6', channelId: CHANNEL }),
    /Invalid permission bitfield/,
  );
});

test('effective: non-snowflake ids are rejected before any REST call', async () => {
  const calls: DiscordRequest[] = [];
  const rest: RestExecutor = async (req): Promise<DiscordResponse> => {
    calls.push(req);
    return { status: 200, data: {} };
  };
  const h = createPermissionsHelper(rest);
  const bad = [
    { guildId: '1/../../oauth2/applications/@me', userId: '2' },
    { guildId: '1', userId: '2', channelId: '3/messages' },
    { guildId: '1' } as unknown as { guildId: string; userId: string },
    { guildId: 1, userId: '2' } as unknown as { guildId: string; userId: string },
  ];
  for (const opts of bad) {
    await assert.rejects(h.effective(opts), /must be a snowflake/);
  }
  assert.equal(calls.length, 0);
});
