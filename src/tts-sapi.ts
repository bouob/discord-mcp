// voice.speak text-to-speech through Windows SAPI (System.Speech), run in a PowerShell child process.
// The text goes in on stdin and the voice name in an environment variable, so neither is parsed as script.
// SAPI writes raw 48 kHz 16-bit stereo PCM, which @discordjs/voice encodes with opusscript (no ffmpeg needed).
import { execFile } from 'node:child_process';

export const TTS_VOICE_ENV = 'DISCORD_MCP_TTS_VOICE';
export const DEFAULT_TTS_VOICE = 'Microsoft Yating';
export const MAX_SPEAK_CHARS = 1000;
const SYNTH_TIMEOUT_MS = 60_000;
const MAX_PCM_BYTES = 64 * 1024 * 1024;

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$text = [Console]::In.ReadToEnd()
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $names = $synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name }
  if ($names -notcontains $env:TTS_VOICE) { [Console]::Error.Write('Voice not installed: ' + $env:TTS_VOICE + '. Installed: ' + ($names -join ', ')); exit 2 }
  $synth.SelectVoice($env:TTS_VOICE)
  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Stereo)
  $pcm = New-Object System.IO.MemoryStream
  $synth.SetOutputToAudioStream($pcm, $fmt)
  $synth.Speak($text)
  $synth.SetOutputToNull()
  $out = [Console]::OpenStandardOutput()
  $out.Write($pcm.GetBuffer(), 0, [int]$pcm.Length)
  $out.Flush()
} finally { $synth.Dispose() }
`;

/** Speaks `text` with a SAPI voice and returns raw PCM (s16le, 48 kHz, stereo). */
export function synthesizeSapi(text: string, voice = process.env[TTS_VOICE_ENV] || DEFAULT_TTS_VOICE): Promise<Buffer> {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('voice.speak uses Windows SAPI and is only available when the server runs on Windows'));
  }
  if (!text.trim()) return Promise.reject(new Error('Text to speak is empty'));
  if (text.length > MAX_SPEAK_CHARS) return Promise.reject(new Error(`Text to speak is longer than ${MAX_SPEAK_CHARS} characters`));

  // PowerShell 7 (System.Speech on .NET) also lists the OneCore voices such as Microsoft Yating;
  // Windows PowerShell 5.1 only sees the older Desktop voices, so it is the fallback.
  return runSynth('pwsh.exe', text, voice).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return runSynth('powershell.exe', text, voice).catch((fallbackError: Error) => {
      throw new Error(`${fallbackError.message} (Windows PowerShell 5.1 only has Desktop voices; install PowerShell 7 for voices such as ${DEFAULT_TTS_VOICE})`);
    });
  });
}

function runSynth(shell: string, text: string, voice: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      shell,
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { encoding: 'buffer', env: { ...process.env, TTS_VOICE: voice }, timeout: SYNTH_TIMEOUT_MS, maxBuffer: MAX_PCM_BYTES, windowsHide: true },
      (error, stdout, stderr) => {
        if (error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(error);
        } else if (error) {
          const detail = stderr.toString('utf8').trim() || error.message;
          reject(new Error(`Speech synthesis failed: ${detail}`));
        } else if (stdout.length === 0) {
          reject(new Error('Speech synthesis produced no audio'));
        } else {
          resolve(stdout);
        }
      },
    );
    child.stdin?.end(text, 'utf8');
  });
}
