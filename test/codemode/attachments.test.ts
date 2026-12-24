import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { MAX_FILE_BYTES } from '../../src/codemode/attachments.js';
import { DEFAULT_LIMITS, createExecSession } from '../../src/codemode/execute.js';
import { createRestExecutor } from '../../src/codemode/rest.js';
import { createCodeMode } from '../../src/codemode/server.js';
import { loadSpec } from '../../src/codemode/spec.js';
import type { DiscordRequest, Policy, PolicyConfig, RestExecutor } from '../../src/codemode/types.js';

const spec = loadSpec();
const WRITABLE: PolicyConfig = {
  allow: [],
  deny: [],
  readOnly: false,
  scopeGuilds: [],
  scopeCategories: [],
  allowDangerousPerms: false,
};

// ---------------------------------------------------------------------------
// Local HTTP server (stands in for file hosts and for Discord) and upload directory
// ---------------------------------------------------------------------------

interface Captured {
  url: string;
  contentType: string;
  body: Buffer;
}

let base = '';
let hits = 0;
let captured: Captured[] = [];
let root = '';
let uploadDir = '';
let outsideFile = '';

const server = http.createServer((req, res) => {
  hits += 1;
  if (req.url?.startsWith('/api/')) {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      captured.push({ url: req.url!, contentType: req.headers['content-type'] ?? '', body: Buffer.concat(chunks) });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"1"}');
    });
    return;
  }
  if (req.url === '/slow.png') {
    const timer = setTimeout(() => res.end('late'), 1000);
    res.on('close', () => clearTimeout(timer));
    return;
  }
  res.end('remote-bytes');
});

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'codemode-upload-'));
  uploadDir = path.join(root, 'uploads');
  fs.mkdirSync(uploadDir);
  fs.writeFileSync(path.join(uploadDir, 'ok.txt'), 'local-bytes');
  fs.writeFileSync(path.join(uploadDir, 'big.bin'), '');
  fs.truncateSync(path.join(uploadDir, 'big.bin'), MAX_FILE_BYTES + 1);
  outsideFile = path.join(root, 'secret.txt');
  fs.writeFileSync(outsideFile, 'secret');
});

after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fakeRest() {
  const calls: DiscordRequest[] = [];
  const rest: RestExecutor = async (req) => {
    calls.push(req);
    return { status: 200, data: { id: 'm1' } };
  };
  return { rest, calls };
}

interface SetupOptions {
  config?: Partial<PolicyConfig>;
  uploadDir?: string | null;
  allowLoopback?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
}

function setup(opts: SetupOptions = {}) {
  const fake = fakeRest();
  const audit: string[] = [];
  const mode = createCodeMode({
    spec,
    policyConfig: { ...WRITABLE, ...opts.config },
    rest: fake.rest,
    defaultGuildId: null,
    uploadDir: opts.uploadDir === null ? undefined : (opts.uploadDir ?? uploadDir),
    remoteOptions: opts.allowLoopback === false ? undefined : { isBlocked: () => false, maxBytes: opts.maxBytes },
    limits: opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : undefined,
    audit: (line) => void audit.push(line),
  });
  /** Send one request from the sandbox; resolves to 'sent' or the thrown message. */
  const send = async (request: object): Promise<{ result: string; requests: any[] }> => {
    const res = await mode.call('discord_execute', {
      code: `async () => {
        try { await discord.request(${JSON.stringify(request)}); return 'sent'; }
        catch (e) { return e.message; }
      }`,
    });
    return JSON.parse(res.content[0].text) as { result: string; requests: any[] };
  };
  return { ...fake, audit, mode, send };
}

const post = (files: unknown, extra: object = {}) => ({
  method: 'POST',
  path: '/channels/1/messages',
  body: { content: 'x' },
  files,
  ...extra,
});

// ---------------------------------------------------------------------------
// Validation and ordering
// ---------------------------------------------------------------------------

test('files: invalid shapes are rejected with a clear message and nothing is sent', async () => {
  const { send, calls } = setup();
  const cases: Array<[unknown, RegExp]> = [
    [[], /array of 1-10/],
    [Array(11).fill({ text: 'a', name: 'a' }), /array of 1-10/],
    [{ text: 'a', name: 'a' }, /array of 1-10/],
    [null, /array of 1-10/],
    [['a'], /must be an object/],
    [[null], /must be an object/],
    [[{}], /exactly one of source or text/],
    [[{ source: 'ok.txt', text: 'a', name: 'a' }], /exactly one of source or text/],
    [[{ source: 'ok.txt', url: 'x' }], /unknown key "url"/],
    [[{ source: '' }], /source must be a non-empty string/],
    [[{ source: 5 }], /source must be a non-empty string/],
    [[{ text: 5, name: 'a' }], /text must be a string/],
    [[{ text: 'a' }], /name is required/],
    ...['', 'a/b', 'a\\b', 'a\nb', 'a\u0000b', 'x'.repeat(201), 7].map(
      (name): [unknown, RegExp] => [[{ text: 'a', name }], /\.name must be/],
    ),
  ];
  for (const [files, expected] of cases) {
    assert.match((await send(post(files))).result, expected, JSON.stringify(files));
  }
  assert.equal(calls.length, 0);
});

test('files: a denied or read-only request reads no file and downloads nothing', async () => {
  // A missing local file would fail differently if it were resolved, and the URL would hit the server.
  const files = [{ source: `${base}/a.png` }, { source: 'does-not-exist.txt' }];
  for (const config of [{ deny: ['create_message'] }, { readOnly: true }]) {
    const { send, calls, audit } = setup({ config });
    const before_ = hits;
    const out = await send(post(files));
    assert.match(out.result, /^Denied:/);
    assert.equal(hits, before_);
    assert.equal(calls.length, 0);
    assert.equal(out.requests[0].files, 2);
    assert.match(audit[0], /DENIED 0ms files=2\n$/);
  }
});

test('files: an operation without upload support fails before anything is loaded', async () => {
  const { send, calls, audit } = setup();
  const before_ = hits;
  const out = await send({
    method: 'POST',
    path: '/guilds/1/channels',
    body: { name: 'x' },
    files: [{ source: `${base}/a.png` }],
  });
  assert.match(out.result, /files is not supported for create_guild_channel/);
  assert.equal(hits, before_);
  assert.equal(calls.length, 0);
  assert.match(audit[0], /create_guild_channel .* ERROR \d+ms files=1\n$/);
});

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

test('files: upload-directory file, remote URL and generated text are loaded in the host', async () => {
  const { send, calls } = setup();
  const out = await send(
    post([
      { source: 'ok.txt' },
      { source: path.join(uploadDir, 'ok.txt'), name: 'renamed.bin' },
      { source: `${base}/pics/cat.png` },
      { text: 'a,b\n1,中文\n', name: 'report.csv' },
      { text: 'plain', name: 'notes' },
    ]),
  );
  assert.equal(out.result, 'sent');
  assert.deepEqual(
    calls[0].files?.map((f) => [f.name, f.data.toString('utf8'), f.contentType]),
    [
      ['ok.txt', 'local-bytes', 'text/plain; charset=utf-8'],
      ['renamed.bin', 'local-bytes', undefined],
      ['cat.png', 'remote-bytes', undefined],
      ['report.csv', 'a,b\n1,中文\n', 'text/csv; charset=utf-8'],
      ['notes', 'plain', 'text/plain; charset=utf-8'],
    ],
  );
  assert.equal(calls[0].appendToFormData, false);
});

test('files: a name taken from a URL is cleaned of separators and control characters', async () => {
  const { send, calls } = setup();
  await send(post([{ source: `${base}/a%5Cb%0D%0Ac.png` }]));
  assert.equal(calls[0].files?.[0].name, 'a_b__c.png');
});

test('files: paths outside the upload directory, or with it unset, are refused', async () => {
  const { send, calls } = setup();
  for (const source of [outsideFile, '../secret.txt', 'sub/../../secret.txt']) {
    assert.match((await send(post([{ source }]))).result, /files\[0\]: File is outside/);
  }
  const unset = setup({ uploadDir: null });
  assert.match((await unset.send(post([{ source: 'ok.txt' }]))).result, /Uploading local files is disabled/);
  assert.equal(calls.length + unset.calls.length, 0);
});

test('files: filesystem errors do not leak absolute host paths', async () => {
  const missing = path.join(root, 'no-such-dir');
  const { send, calls } = setup({ uploadDir: missing });
  const out = await send(post([{ source: 'ok.txt' }]));
  assert.match(out.result, /could not read the file \(ENOENT\)/);
  assert.ok(!JSON.stringify(out).includes('no-such-dir'));
  assert.equal(calls.length, 0);
});

test('files: private addresses are refused without connecting', async () => {
  const { send, calls } = setup({ allowLoopback: false });
  const before_ = hits;
  assert.match((await send(post([{ source: `${base}/a.png` }]))).result, /Blocked address: 127\.0\.0\.1/);
  assert.equal(hits, before_);
  assert.equal(calls.length, 0);
});

test('files: oversize local and remote files are refused, and one failure sends nothing', async () => {
  const local = setup();
  const out = await local.send(post([{ source: 'ok.txt' }, { source: 'big.bin' }]));
  assert.match(out.result, /files\[1\]: file is larger than 26214400 bytes/);
  const remote = setup({ maxBytes: 4 });
  assert.match((await remote.send(post([{ source: `${base}/a.png` }]))).result, /File larger than 4 bytes/);
  assert.equal(local.calls.length + remote.calls.length, 0);
});

test('files: parallel requests share one file limit per execute', async () => {
  const { mode, calls } = setup();
  const files = Array.from({ length: 6 }, (_, i) => ({ text: 'x', name: `${i}.txt` }));
  const res = await mode.call('discord_execute', {
    code: `async () => (await Promise.allSettled([1, 2].map(() => discord.request(${JSON.stringify(post(files))}))))
      .map((r) => r.reason?.message ?? 'sent')`,
  });
  assert.deepEqual(JSON.parse(res.content[0].text).result, ['sent', 'File limit exceeded (10 per execute)']);
  assert.equal(calls.length, 1);
});

test('files: oversize generated text is refused', async () => {
  const { rest, calls } = fakeRest();
  const policy: Policy = {
    check: async () => ({ ok: true, op: { operationId: 'create_message', method: 'POST', pathTemplate: '' } }),
  };
  const session = createExecSession({ rest, policy, defaultGuildId: null, limits: DEFAULT_LIMITS, audit: () => {} });
  const request = post([{ text: 'x'.repeat(MAX_FILE_BYTES + 1), name: 'big.txt' }]);
  await assert.rejects(async () => session.hostObjects.discord.request(request), /file is larger than/);
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------------------
// Audit and log
// ---------------------------------------------------------------------------

test('files: request log and audit line carry the count only', async () => {
  const ok = setup();
  const out = await ok.send(post([{ source: 'ok.txt', name: 'hidden-name.txt' }, { text: 'topsecret', name: 'b.csv' }]));
  const failed = setup();
  const bad = await failed.send(post([{ source: 'hidden-missing.txt' }]));
  assert.deepEqual(out.requests, [{ method: 'POST', operationId: 'create_message', files: 2, status: 200 }]);
  assert.deepEqual(bad.requests, [
    { method: 'POST', operationId: 'create_message', files: 1, error: 'files could not be loaded; nothing was sent' },
  ]);
  assert.match(ok.audit[0], /create_message POST \/channels\/1\/messages 200 \d+ms files=2\n$/);
  assert.match(failed.audit[0], /create_message POST \/channels\/1\/messages ERROR \d+ms files=1\n$/);
  for (const line of [...ok.audit, ...failed.audit]) assert.doesNotMatch(line, /ok\.txt|hidden|csv|topsecret/);
});

// ---------------------------------------------------------------------------
// Execute already over
// ---------------------------------------------------------------------------

test('files: a download still running when execute times out is never sent', async () => {
  const { mode, calls, audit } = setup({ timeoutMs: 300 });
  const res = await mode.call('discord_execute', {
    code: `async () => discord.request(${JSON.stringify(post([{ source: `${base}/slow.png` }]))})`,
  });
  assert.match(res.content[0].text, /timed out/);
  await sleep(1100);
  assert.equal(calls.length, 0);
  assert.match(audit[0], /ERROR \d+ms files=1/);
});

test('files: an unawaited upload is dropped once execute has returned', async () => {
  const { mode, calls } = setup();
  await mode.call('discord_execute', {
    code: `async () => { discord.request(${JSON.stringify(post([{ source: `${base}/slow.png` }]))}); return 1; }`,
  });
  await sleep(1100);
  assert.equal(calls.length, 0);
});

test('files: loading that finishes after execute ended is not sent', async () => {
  const { rest, calls } = fakeRest();
  const ended = new AbortController();
  // The execute ends while the policy check is still pending; the text file then loads instantly.
  const policy: Policy = {
    check: async () => {
      ended.abort(new Error('execute already ended'));
      return { ok: true, op: { operationId: 'create_message', method: 'POST', pathTemplate: '' } };
    },
  };
  const deps = { rest, policy, defaultGuildId: null, limits: DEFAULT_LIMITS, audit: () => {} };
  const session = createExecSession(deps, ended.signal);
  const request = post([{ text: 'a', name: 'a.txt' }]);
  await assert.rejects(async () => session.hostObjects.discord.request(request), /execute already ended/);
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------------------
// Wire format (real @discordjs/rest against the local server)
// ---------------------------------------------------------------------------

async function parseForm(request: Captured) {
  const form = await new Response(request.body, { headers: { 'content-type': request.contentType } }).formData();
  return Promise.all(
    [...form.entries()].map(async ([key, value]) =>
      typeof value === 'string' ? [key, value] : [key, value.name, value.type, await value.text()],
    ),
  );
}

function wireSetup() {
  captured = [];
  const mode = createCodeMode({
    spec,
    policyConfig: WRITABLE,
    rest: createRestExecutor('test-token', `${base}/api`),
    defaultGuildId: null,
    audit: () => {},
  });
  return async (request: object): Promise<Captured> => {
    const res = await mode.call('discord_execute', {
      code: `async () => (await discord.request(${JSON.stringify(request)})).status`,
    });
    assert.equal(JSON.parse(res.content[0].text).result, 200, res.content[0].text);
    return captured[captured.length - 1];
  };
}

test('wire: messages use files[n] parts plus payload_json', async () => {
  const wire = wireSetup();
  const sent = await wire(post([{ text: 'one', name: 'a.txt' }, { text: '{}', name: 'b.json' }]));
  assert.equal(sent.url, '/api/v10/channels/1/messages');
  assert.deepEqual(await parseForm(sent), [
    ['files[0]', 'a.txt', 'text/plain; charset=utf-8', 'one'],
    ['files[1]', 'b.json', 'application/json', '{}'],
    ['payload_json', '{"content":"x"}'],
  ]);
});

test('wire: a sticker uses plain form fields plus one file part', async () => {
  const wire = wireSetup();
  const sticker = {
    method: 'POST',
    path: '/guilds/1/stickers',
    body: { name: 'wave', tags: 'wave', description: '' },
    files: [{ text: '{"v":1}', name: 'wave.json' }],
  };
  assert.deepEqual(await parseForm(await wire(sticker)), [
    ['file', 'wave.json', 'application/json', '{"v":1}'],
    ['name', 'wave'],
    ['tags', 'wave'],
    ['description', ''],
  ]);
});

test('wire: array query values repeat the parameter and empty arrays send nothing', async () => {
  const wire = wireSetup();
  const sent = await wire({
    method: 'GET',
    path: '/guilds/1/messages/search',
    query: { author_id: ['2', '3'], limit: 5, has: [], content: 'a&b=c', pinned: [true] },
  });
  assert.equal(sent.url, '/api/v10/guilds/1/messages/search?author_id=2&author_id=3&limit=5&content=a%26b%3Dc&pinned=true');
});

test('query: nested arrays, objects and null are still rejected', async () => {
  const { send, calls } = setup();
  for (const a of [[['1']], [{ b: 1 }], [null], { b: 1 }, null]) {
    const out = await send({ method: 'GET', path: '/channels/1/messages', query: { a } });
    assert.match(out.result, /query\.a must be/, JSON.stringify(a));
  }
  assert.equal(calls.length, 0);
});

test('files: a sticker takes one file and only name, tags and description', async () => {
  const { send, calls } = setup();
  const file = { source: 'does-not-exist.png' };
  const sticker = (body: unknown, files: unknown[] = [file]) => ({
    method: 'POST',
    path: '/guilds/1/stickers',
    body,
    files,
  });
  const ok = { name: 'wave', tags: 'wave' };
  assert.match((await send(sticker(ok, [file, file]))).result, /exactly one file/);
  assert.match((await send(sticker({ ...ok, file: 'x' }))).result, /only the strings/);
  assert.match((await send(sticker({ ...ok, tags: ['a'] }))).result, /only the strings/);
  assert.match((await send(sticker(undefined))).result, /needs body/);
  assert.equal(calls.length, 0);
});

test('spec: the multipart-only sticker schema is still shown to search', () => {
  const doc = JSON.parse(spec.sandboxJson).paths['/guilds/{guild_id}/stickers'].post.requestBody;
  assert.equal(doc.contentType, 'multipart/form-data');
  assert.deepEqual(doc.schema.required, ['name', 'tags', 'file']);
});
