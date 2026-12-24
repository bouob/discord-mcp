/** HTTP and SSE were removed in 3.0. Fail loudly so an old config does not silently fall back to stdio. */
export function assertStdioOnly(env: NodeJS.ProcessEnv): void {
  const transport = env.MCP_TRANSPORT?.trim();
  if (transport && transport !== 'stdio') {
    throw new Error(`MCP_TRANSPORT=${transport} is not supported: discord-mcp only speaks stdio. Remove the variable.`);
  }
  if (env.MCP_HTTP_PORT) {
    throw new Error('MCP_HTTP_PORT is not supported: the HTTP server was removed. Remove the variable and use stdio.');
  }
}
