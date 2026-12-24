# Voice Channel Workflow

## Actions via `discord_execute`

| Action | Description | Required Params |
|--------|-------------|-----------------|
| join | Join voice channel | guildId, channelId |
| leave | Leave voice channel | guildId, channelId |
| play | Play an audio file from a public http(s) URL or `DISCORD_MCP_UPLOAD_DIR` | guildId, url |
| speak | Beta: say text aloud with a Windows SAPI voice (server must run on Windows) | guildId, text (max 1000 chars), voice? |
| stop | Stop audio playback | guildId |
| set_volume | Volume 0-100 for the current or next audio | guildId, volume |

> **Note**: `volume` accepts both number (`50`) and string (`"50"`).

## Queries via `discord_query`

| Resource | Filters | Description |
|----------|---------|-------------|
| voice_connections | - | Get active voice connections |

## Examples

### Join a voice channel
```json
{
  "operation": "voice",
  "action": "join",
  "params": {
    "guildId": "server_id",
    "channelId": "voice_channel_id"
  }
}
```

### Play audio
```json
{
  "operation": "voice",
  "action": "play",
  "params": {
    "guildId": "server_id",
    "url": "https://example.com/audio.mp3"
  }
}
```

### Speak text (beta)
Beta, Windows only: on any other OS the call fails with a clear error. The bot must already be in a voice channel (`join` first). `voice` is optional: it defaults to
`DISCORD_MCP_TTS_VOICE`, or `Microsoft Yating` (Taiwan Mandarin). An unknown voice fails with the list of
installed voices. Speech is raw PCM, so it plays and changes volume without FFmpeg.
```json
{
  "operation": "voice",
  "action": "speak",
  "params": {
    "guildId": "server_id",
    "text": "大家好，我是 Claude。"
  }
}
```

### Set volume
```json
{
  "operation": "voice",
  "action": "set_volume",
  "params": { "guildId": "server_id", "volume": 50 }
}
```
Speech and audio that started below 100% change at once; otherwise the level applies from the next `play` or
`speak`. `play` at a volume other than 100% needs FFmpeg.

### Stop audio
```json
{
  "operation": "voice",
  "action": "stop",
  "params": {
    "guildId": "server_id"
  }
}
```

### Leave voice channel
```json
{
  "operation": "voice",
  "action": "leave",
  "params": {
    "guildId": "server_id",
    "channelId": "voice_channel_id"
  }
}
```

### Check active connections
```json
{
  "resource": "voice_connections"
}
```

## Audio Playback Workflow

Complete audio playback sequence:

```json
{
  "operations": [
    {
      "operation": "voice",
      "action": "join",
      "params": { "guildId": "123", "channelId": "456" }
    },
    {
      "operation": "voice",
      "action": "play",
      "params": { "guildId": "123", "url": "https://example.com/music.mp3" }
    }
  ],
  "stopOnError": true
}
```

## Supported Audio Formats

- Ogg Opus and WebM Opus play as-is
- MP3, WAV, FLAC, MP4/M4A and Ogg Vorbis need FFmpeg on `PATH`
- Playlists, streams and video pages (such as YouTube URLs) are refused
