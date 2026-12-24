// Starts the real entry point in Code Mode and talks to it with the official client, once per protocol era.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { SERVER_VERSION } from '../../src/version.js';

type Mode = 'legacy' | { pin: string };

async function connect(mode: Mode): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/index-hybrid.ts'],
      // An empty token keeps dotenv from loading a real one, so nothing can reach Discord.
      env: { ...(process.env as Record<string, string>), DISCORD_MCP_MODE: 'codemode', DISCORD_TOKEN: '' },
      stderr: 'ignore',
    }),
  );
  return client;
}

const cases: Array<{ name: string; mode: Mode; era: string }> = [
  { name: '2025 clients (initialize handshake)', mode: 'legacy', era: 'legacy' },
  { name: '2026-07-28 clients', mode: { pin: '2026-07-28' }, era: 'modern' },
];

for (const { name, mode, era } of cases) {
  test(`stdio serves ${name}`, { timeout: 30_000 }, async () => {
    const client = await connect(mode);
    try {
      assert.equal(client.getProtocolEra(), era);
      assert.equal(client.getServerVersion()?.version, SERVER_VERSION);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((t) => t.name), ['discord_search', 'discord_execute']);
      const search = await client.callTool({ name: 'discord_search', arguments: { code: 'async () => 1 + 1' } });
      assert.deepEqual(search.content, [{ type: 'text', text: '2' }]);
      const execute = await client.callTool({ name: 'discord_execute', arguments: { code: 'async () => 1' } });
      assert.equal(execute.isError, true);
    } finally {
      await client.close();
    }
  });
}
