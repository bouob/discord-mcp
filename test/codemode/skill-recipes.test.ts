import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSpec } from '../../src/codemode/spec.js';
import { runInSandbox } from '../../src/codemode/sandbox.js';
import type { HttpMethod } from '../../src/codemode/types.js';

// Keeps discord-skill/workflows/codemode-recipes.md honest after `npm run update-spec`.
const recipes = readFileSync(new URL('../../discord-skill/workflows/codemode-recipes.md', import.meta.url), 'utf8');
const blocks = [...recipes.matchAll(/```js\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
const spec = loadSpec();

function requestCalls(code: string): Array<{ method: HttpMethod; path: string }> {
  const calls = [...code.matchAll(/method: '(GET|POST|PUT|PATCH|DELETE)',\s*path: (`[^`]+`|'[^']+')/g)];
  // Template placeholders such as ${defaultGuildId} stand in for snowflakes.
  return calls.map((m) => ({ method: m[1] as HttpMethod, path: m[2].slice(1, -1).replace(/\$\{[^}]+\}/g, '1') }));
}

test('recipes file has code blocks with requests', () => {
  assert.ok(blocks.length >= 15, String(blocks.length));
  assert.ok(blocks.flatMap(requestCalls).length >= 20);
});

test('every recipe request matches a bot-token operation in the spec', () => {
  for (const { method, path } of blocks.flatMap(requestCalls)) {
    assert.notEqual(spec.match(method, path), null, `${method} ${path}`);
  }
});

test('every recipe parses in the QuickJS sandbox', async () => {
  for (const code of blocks) {
    // typeof on the function only parses it; nothing runs, so no host objects are needed.
    const r = await runInSandbox({
      code: `async () => typeof (${code.trim()})`,
      globalsJson: {},
      hostObjects: {},
      limits: { memoryBytes: 16 * 1024 * 1024, timeoutMs: 1500 },
    });
    assert.deepEqual(r, { ok: true, value: 'function' }, code);
  }
});
