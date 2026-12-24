import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportRows, toCsv } from '../../src/codemode/export.js';
import { DEFAULT_LIMITS, createExecSession } from '../../src/codemode/execute.js';
import { runInSandbox } from '../../src/codemode/sandbox.js';
import type { Policy } from '../../src/codemode/types.js';

const tmp = (): string => mkdtempSync(path.join(os.tmpdir(), 'dmcp-export-'));
const rows = [
  { user: 'alice', messages: 3, channels: ['一般', 'dev'] },
  { user: 'bob, "the builder"', messages: 1, note: 'line1\nline2' },
  { user: '=HYPERLINK("http://x")', messages: -2 },
];

// Minimal CSV parser (RFC 4180 quoting) so E2 checks the file round-trips, not just its text.
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); out.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  return out;
}

test('E1: names with paths, "..", or reserved characters are refused', async () => {
  const dir = tmp();
  for (const name of ['../evil', '..\\evil', 'a/b', 'C:\\x', '/etc/passwd', '..', '.hidden', 'a?b', 'x'.repeat(101), '']) {
    await assert.rejects(exportRows({ rows, format: 'json', name }, dir), /files\.export/, name);
  }
  assert.deepEqual(readdirSync(dir), []);
  assert.deepEqual(readdirSync(path.dirname(dir)).filter((f) => f === 'evil' || f === 'evil.json'), []);
});

test('E1: an existing file is never overwritten', async () => {
  const dir = tmp();
  await exportRows({ rows, format: 'json', name: 'same' }, dir);
  await assert.rejects(exportRows({ rows: [], format: 'json', name: 'same.json' }, dir), /already exists/);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'same.json'), 'utf8')).length, rows.length);
});

test('E2: json export parses back to the same rows', async () => {
  const dir = tmp();
  const r = await exportRows({ rows, format: 'json', name: 'members' }, dir);
  assert.equal(r.path, path.join(dir, 'members.json'));
  assert.equal(r.rows, rows.length);
  assert.deepEqual(JSON.parse(readFileSync(r.path, 'utf8')), rows);
});

test('E2: csv export parses with one line per row and escapes quotes, newlines and formulas', async () => {
  const dir = tmp();
  const r = await exportRows({ rows, format: 'csv', name: 'activity' }, dir);
  const text = readFileSync(r.path, 'utf8');
  assert.ok(text.startsWith('\uFEFF'));
  const table = parseCsv(text.slice(1));
  assert.equal(table.length, rows.length + 1);
  assert.deepEqual(table[0], ['user', 'messages', 'channels', 'note']);
  assert.deepEqual(table[1], ['alice', '3', '["一般","dev"]', '']);
  assert.deepEqual(table[2], ['bob, "the builder"', '1', '', 'line1\nline2']);
  assert.deepEqual(table[3], [`'=HYPERLINK("http://x")`, '-2', '', '']);
});

test('default name is timestamped with the format extension', async () => {
  const dir = tmp();
  const r = await exportRows({ rows: [], format: 'csv' }, dir);
  assert.match(path.basename(r.path), /^export-\d{4}-.*\.csv$/);
  assert.equal(toCsv([]), '\uFEFF\r\n');
});

test('rows and format are validated', async () => {
  const dir = tmp();
  await assert.rejects(exportRows({ rows: 'x', format: 'csv' }, dir), /must be an array/);
  await assert.rejects(exportRows({ rows: [1], format: 'csv' }, dir), /rows\[0\]/);
  await assert.rejects(exportRows({ rows, format: 'xlsx' }, dir), /format/);
});

test('files.export works from the sandbox without any Discord request', async () => {
  const dir = tmp();
  let restCalls = 0;
  const session = createExecSession({
    rest: async () => { restCalls++; return { status: 200, data: null }; },
    policy: { check: async () => ({ ok: false, reason: 'read-only' }) } as unknown as Policy,
    defaultGuildId: null,
    limits: DEFAULT_LIMITS,
    audit: () => {},
    exportDir: dir,
  });
  const out = await runInSandbox({
    code: "async () => files.export({ rows: [{ a: 1 }, { a: 2 }], format: 'json', name: 'sb' })",
    globalsJson: {},
    hostObjects: session.hostObjects,
    limits: { memoryBytes: 16 * 1024 * 1024, timeoutMs: 3000 },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal((out as { value: { rows: number } }).value.rows, 2);
  assert.equal(restCalls, 0);
  assert.deepEqual(session.log, []);
});
