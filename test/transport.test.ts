import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertStdioOnly } from '../src/transport.js';

test('stdio settings are accepted', () => {
  assertStdioOnly({});
  assertStdioOnly({ MCP_TRANSPORT: '' });
  assertStdioOnly({ MCP_TRANSPORT: 'stdio' });
  assertStdioOnly({ PORT: '3000' });
});

test('removed transports are rejected with the variable name', () => {
  assert.throws(() => assertStdioOnly({ MCP_TRANSPORT: 'sse' }), /MCP_TRANSPORT=sse is not supported/);
  assert.throws(() => assertStdioOnly({ MCP_HTTP_PORT: '3000' }), /MCP_HTTP_PORT is not supported/);
});
