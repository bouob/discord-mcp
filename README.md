# discord-mcp

A [Model Context Protocol](https://modelcontextprotocol.io/) server that lets LLM agents manage Discord servers: messages, channels, roles, moderation, threads, voice, webhooks, events and more — through a small, token-efficient tool surface.

[繁體中文說明](README.zh-TW.md)

> **Status:** two modes are available. The default 4-tool *hybrid* mode, and a 2-tool **Code Mode** (`search` + `execute` over the official Discord OpenAPI spec, run in a QuickJS sandbox, read-only by default) — see [Code Mode](#code-mode) and [Roadmap](#roadmap).

## Why

| | discord-mcp | Typical Discord MCP servers |
|---|---|---|
| Tool definitions loaded up front | 4 tools, ~540 tokens | 15–220 tools |
| Voice: join channel, play audio, speak text (beta, Windows only) | ✅ | ❌ |
| Moderation: ban / kick / timeout / audit log / AutoMod | ✅ | partial |
| Threads, scheduled events, webhooks, emoji & stickers | ✅ | partial |
| Batch several operations in one call | ✅ | rare |
| Bundled agent skill (usage guide for LLMs) | ✅ [`discord-skill/`](discord-skill/) | ❌ |

## Quick start

### 1. Create a bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** → **Bot** → **Reset Token** and copy it.
2. Enable the **Server Members** and **Message Content** privileged intents. The bot requests both at login and fails to connect if either is off.
3. Invite the bot with the permissions you need (see [Bot permissions](#bot-permissions)).

### 2. Build

```bash
git clone https://github.com/bouob/discord-mcp.git
cd discord-mcp
npm install
npm run build
```

Requires Node.js 22.12 or later. Voice needs no native build: DAVE end-to-end encryption (`@snazzah/davey`) ships prebuilt and the Opus encoder is pure JS (`opusscript`).

For voice playback, Ogg Opus and WebM Opus files play as-is. Other formats (MP3, WAV, FLAC, M4A) and any volume other than 100% need [FFmpeg](https://ffmpeg.org/) on `PATH` (for example `winget install ffmpeg` or `brew install ffmpeg`).

**Beta:** `voice.speak` says text aloud with a Windows SAPI voice (default `Microsoft Yating`, Taiwan Mandarin; set `DISCORD_MCP_TTS_VOICE` to change it). It needs no FFmpeg, works only when the server runs on Windows, and voices such as Yating need PowerShell 7 (`pwsh`).

### 3. Register with your MCP client

```json
{
  "mcpServers": {
    "discord": {
      "command": "node",
      "args": ["/absolute/path/to/discord-mcp/dist/index-hybrid.js"],
      "env": {
        "DISCORD_TOKEN": "your-bot-token",
        "DISCORD_GUILD_ID": "your-default-server-id"
      }
    }
  }
}
```

Claude Code: `claude mcp add discord -e DISCORD_TOKEN=... -e DISCORD_GUILD_ID=... -- node /absolute/path/to/discord-mcp/dist/index-hybrid.js`

### 4. (Optional) Install the agent skill

```bash
bash scripts/install-skill.sh
```

The skill teaches the model which operations exist and how to call them, so it rarely needs `discord_help`.

## Tools

| Tool | Purpose |
|------|---------|
| `discord_execute` | Run one action: `{ operation, action, params }` |
| `discord_query` | Read data: `{ resource, filters?, limit? }` |
| `discord_batch` | Run several actions in order: `{ operations[], stopOnError? }` |
| `discord_help` | List operations, or the actions and params of one operation |

**Operations:** `message`, `dm`, `channel`, `category`, `role`, `member`, `server`, `voice`, `moderation`, `thread`, `webhook`, `event`, `emoji`, `sticker`, `invite`, `file`, `interactive`, `analytics`

**Query resources:** `messages`, `pinned_messages`, `message_history`, `attachments`, `dm_messages`, `channels`, `channel_structure`, `category_channels`, `members`, `member`, `roles`, `server`, `server_stats`, `server_widget`, `welcome_screen`, `events`, `invites`, `webhooks`, `emojis`, `stickers`, `automod_rules`, `voice_connections`, `bans`, `audit_logs`, `active_threads`

Example:

```json
{
  "operation": "message",
  "action": "send",
  "params": { "channelId": "123456789012345678", "content": "Hello from discord-mcp" }
}
```

Full reference: [`discord-skill/reference/api-actions.md`](discord-skill/reference/api-actions.md). Guide for LLM agents: [`docs/llm-usage.md`](docs/llm-usage.md).

## Code Mode

Code Mode replaces the per-action tools with two: the model writes a short JavaScript function, it runs in a sandbox, and only the final return value comes back. It covers every bot-token REST endpoint in Discord's official OpenAPI spec (v10, 242 operations), so nothing needs a hand-written wrapper.

Enable it with `DISCORD_MCP_MODE=codemode`:

```json
{
  "mcpServers": {
    "discord": {
      "command": "node",
      "args": ["/absolute/path/to/discord-mcp/dist/index-hybrid.js"],
      "env": {
        "DISCORD_MCP_MODE": "codemode",
        "DISCORD_TOKEN": "your-bot-token",
        "DISCORD_GUILD_ID": "your-default-server-id",
        "CODEMODE_READ_ONLY": "false"
      }
    }
  }
}
```

| Tool | Purpose |
|------|---------|
| `discord_search` | Run JavaScript over the OpenAPI spec (`spec.paths`, `spec.schemas`) to find endpoints, parameters and bodies |
| `discord_execute` | Run JavaScript that calls `discord.request({ method, path, query?, body?, reason? })`; also `permissions.names/bits/effective`, `defaultGuildId`, and `files.export({ rows, format, name? })`, which writes rows to a CSV or JSON file under the OS temp directory (no Discord request, allowed in read-only mode) |

Both tool definitions together are about 2,600 characters. Multi-step flows (list, filter, act) run in one call and only the returned summary reaches the model.

**Safety defaults**

- **Read-only by default.** Only `GET` passes until you set `CODEMODE_READ_ONLY=false`.
- **Allow/deny by `operationId`** (`CODEMODE_ALLOW`, `CODEMODE_DENY`, `*` wildcards). Deny always wins. Paths that are not in the spec are rejected.
- **Scope limits.** `CODEMODE_SCOPE_GUILDS` and `CODEMODE_SCOPE_CATEGORIES` restrict which servers and categories may be touched. With `CODEMODE_SCOPE_GUILDS` set, writes that name no guild or channel are denied, and so are forwards from, or follows into, channels outside the scope.
- **Dangerous-permission guard.** Requests that grant Administrator, Manage Server, Manage Roles or Manage Webhooks (new roles, overwrites, or handing out a role that has them directly, through an invite or through onboarding) are denied unless `CODEMODE_ALLOW_DANGEROUS_PERMS=true`.
- **Limits per `discord_execute`:** 50 requests, 30 s, 64 MB, 24,000 characters of output.
- **The token never enters the sandbox.** It stays in the host process; the sandbox has no network, filesystem or `require`.
- **Audit log.** Every request writes one line to stderr (`[codemode] <time> <operationId> <METHOD> <path> <status> <ms>`); `reason` becomes Discord's audit-log reason.
- **Works without a token.** Without `DISCORD_TOKEN` the server still lists its tools and `discord_search` works; `discord_execute` reports the missing token. No Gateway login is needed.

`ALLOWED_ACTIONS` / `DENIED_ACTIONS` do not affect Code Mode. Variables and evaluation order: [`docs/configuration.md`](docs/configuration.md). Usage guide for models: [`docs/llm-usage.md`](docs/llm-usage.md).

## Configuration

See [`docs/configuration.md`](docs/configuration.md) for every environment variable and transport option. The essentials:

| Variable | Required | Description |
|----------|----------|-------------|
| `DISCORD_TOKEN` | Yes | Bot token |
| `DISCORD_GUILD_ID` | No | Default server, used when an action omits `guildId` |
| `DISCORD_MCP_MODE` | No | `hybrid` (default), `codemode` or `legacy` |
| `DISCORD_MCP_LEGACY` | No | `true` is the same as `DISCORD_MCP_MODE=legacy` (93 tools) |

## Bot permissions

Grant only what you use:

| Feature | Permissions |
|---------|-------------|
| Messages | View Channels, Send Messages, Read Message History, Manage Messages |
| Channels & roles | Manage Channels, Manage Roles |
| Moderation | Kick Members, Ban Members, Moderate Members, View Audit Log, Manage Server (AutoMod) |
| Voice | Connect, Speak |
| Webhooks, emoji, events | Manage Webhooks, Manage Expressions, Manage Events |

## Security

- The bot can do anything its Discord permissions allow. Give it a dedicated role with the minimum permissions.
- `file.upload`, `emoji.create`, `sticker.create` and `voice.play` read local files from the machine running the server. They are refused unless `DISCORD_MCP_UPLOAD_DIR` is set, and then only files inside that directory can be used. Point it at a directory that holds nothing private.
- For http(s) URLs the server downloads the file itself and refuses loopback, private, link-local (including `169.254.169.254`) and other non-public addresses, on every redirect. Downloads are capped at 25 MB and 10 seconds of inactivity. `voice.play` also accepts only audio files (Ogg, MP3, WAV, FLAC, WebM, MP4/M4A), so a playlist cannot make ffmpeg fetch other addresses.
- `ALLOWED_ACTIONS` / `DENIED_ACTIONS` are **not enforced yet** in hybrid mode. Do not rely on them. Code Mode (`DISCORD_MCP_MODE=codemode`) adds an enforced policy layer, read-only by default.
- The server speaks stdio only and opens no network port.

## Known issues

- `moderation` (`ban`, `unban`, `kick`, `timeout`, `remove_timeout`), every `thread` action, and the `bans` / `audit_logs` / `active_threads` queries can pass arguments in the wrong order. Use Code Mode for these actions.
- `channel.edit` ignores `name`, so it cannot rename a channel. Use Code Mode to rename.
- `discord_batch` runs sequentially and is not transactional: completed steps are not rolled back.
- `analytics.export_chat` fetches at most 100 messages and returns a 2,000-character preview instead of a file.
- `interactive.send_modal` is not implemented; `interactive.send_select_menu` always fails. Buttons are sent but clicks are not handled.
- With `ENABLE_LOGGING=true`, `INFO`/`DEBUG` logs go to stdout and break the stdio transport. Use `LOG_LEVEL=warn`.

These are addressed by Code Mode rather than patched one by one.

## Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| P0 | Sandbox and spec feasibility (QuickJS bridging, limits, spec size) | ✅ Done |
| P1 | Code Mode: `discord_search` + `discord_execute` over all 242 bot-token REST endpoints; policy layer (allow/deny, read-only default, scope limits, dangerous-permission guard) | ✅ Done |
| P2 | Rewritten agent skill (✅); hybrid voice with DAVE encryption (✅) and `voice.speak` text-to-speech (beta, Windows only); Code Mode file export `files.export` (✅); still to do: Code Mode voice host functions | In progress |
| P3 | Watcher: real-time message monitoring and malicious-link detection | Planned |

## License

[MIT](LICENSE). `spec/discord-openapi.json` is a snapshot of [discord/discord-api-spec](https://github.com/discord/discord-api-spec) (MIT, © Discord Inc.). Forked from [sashathelambo/discord-mcp](https://github.com/sashathelambo/discord-mcp) (MIT, © 2025 Dr.vova); the original copyright notice is kept in [LICENSE](LICENSE).
