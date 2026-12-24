// `files` on discord.request: check the shape up front, then read or download only after the policy passed.
// Never write to stdout here: stdout is the MCP stdio channel.

import { open } from 'node:fs/promises';
import path from 'node:path';
import { isRemoteUrl, type RemoteFileOptions } from '../remote-file.js';
import { resolveUploadSource } from '../upload-path.js';
import type { DiscordRequest, FileSpec, UploadFile } from './types.js';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Per request, and per execute in total: requests can run in parallel and each file is held in memory. */
export const MAX_FILES = 10;
const MAX_NAME_CHARS = 200;
const BAD_NAME_CHARS = /[/\\\u0000-\u001f\u007f-\u009f]/g;
const STICKER_FIELDS: ReadonlySet<string> = new Set(['name', 'tags', 'description']);
const CONTENT_TYPES: Record<string, string> = {
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

/** Operations that accept `files`. The sticker endpoint takes plain form fields plus one `file` part. */
const UPLOAD_OPERATIONS: ReadonlyMap<string, 'message' | 'sticker'> = new Map([
  ['create_message', 'message'],
  ['update_message', 'message'],
  ['execute_webhook', 'message'],
  ['update_webhook_message', 'message'],
  ['update_original_webhook_message', 'message'],
  ['create_thread', 'message'],
  ['create_guild_sticker', 'sticker'],
]);

export interface UploadOptions {
  /** Local sources are refused when unset. */
  uploadDir?: string;
  remoteOptions?: RemoteFileOptions;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertName(name: unknown, label: string): asserts name is string {
  if (typeof name !== 'string' || name === '' || name.length > MAX_NAME_CHARS || name.search(BAD_NAME_CHARS) >= 0) {
    throw new Error(`${label}.name must be 1-${MAX_NAME_CHARS} chars without path separators or control characters`);
  }
}

function parseSpec(entry: unknown, index: number): FileSpec {
  const label = `discord.request: files[${index}]`;
  if (!isPlainObject(entry)) throw new Error(`${label} must be an object`);
  const extra = Object.keys(entry).find((key) => !['source', 'text', 'name'].includes(key));
  if (extra !== undefined) throw new Error(`${label} has an unknown key "${extra}" (use source or text, plus name)`);
  const { source, text, name } = entry;
  if (('source' in entry) === ('text' in entry)) throw new Error(`${label} needs exactly one of source or text`);
  if (name !== undefined) assertName(name, label);
  if ('source' in entry) {
    if (typeof source !== 'string' || source === '') throw new Error(`${label}.source must be a non-empty string`);
    return { source, name };
  }
  if (typeof text !== 'string') throw new Error(`${label}.text must be a string`);
  if (name === undefined) throw new Error(`${label}.name is required with text`);
  return { text, name };
}

export function parseFileSpecs(raw: unknown): FileSpec[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_FILES) {
    throw new Error(`discord.request: files must be an array of 1-${MAX_FILES} entries`);
  }
  return raw.map(parseSpec);
}

function stickerFields(body: unknown): Record<string, string> {
  if (!isPlainObject(body)) throw new Error('discord.request: a sticker needs body { name, tags, description }');
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === null) continue;
    if (!STICKER_FIELDS.has(key) || typeof value !== 'string') {
      throw new Error('discord.request: sticker body takes only the strings name, tags and description');
    }
    fields[key] = value;
  }
  return fields;
}

function messageBody(body: unknown): unknown {
  if (body !== undefined && !isPlainObject(body)) throw new Error('discord.request: body must be an object with files');
  return body;
}

function tooLarge(): Error {
  return new Error(`file is larger than ${MAX_FILE_BYTES} bytes`);
}

// Size and content come from the same open handle, so the file cannot be swapped between check and read.
async function readCapped(file: string): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('not a file');
    if (stat.size > MAX_FILE_BYTES) throw tooLarge();
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) return buffer.subarray(0, length);
      length += bytesRead;
      if (length > stat.size) throw new Error('file changed while being read');
    }
  } finally {
    await handle.close();
  }
}

async function loadSource(source: string, options: UploadOptions, signal: AbortSignal) {
  const remote = { maxBytes: MAX_FILE_BYTES, ...options.remoteOptions, signal };
  try {
    const found = await resolveUploadSource(source, options.uploadDir, remote);
    // A string is a local path that passed the upload-directory guard.
    const data = typeof found.data === 'string' ? await readCapped(found.data) : found.data;
    return { data, name: found.name.replace(BAD_NAME_CHARS, '_').slice(0, MAX_NAME_CHARS) || 'file' };
  } catch (err) {
    // Filesystem errors carry absolute host paths in their message.
    const { code } = err as NodeJS.ErrnoException;
    if (code && !isRemoteUrl(source)) throw new Error(`could not read the file (${code})`);
    throw err;
  }
}

function textData(text: string): Buffer {
  if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) throw tooLarge();
  return Buffer.from(text, 'utf8');
}

async function loadFile(spec: FileSpec, options: UploadOptions, signal: AbortSignal): Promise<UploadFile> {
  const isText = 'text' in spec;
  const loaded = isText
    ? { data: textData(spec.text), name: spec.name }
    : await loadSource(spec.source, options, signal);
  const name = spec.name ?? loaded.name;
  const byExtension = CONTENT_TYPES[path.extname(name).toLowerCase()];
  return { data: loaded.data, name, contentType: byExtension ?? (isText ? CONTENT_TYPES['.txt'] : undefined) };
}

/**
 * Build the outgoing multipart request. An operation or body that cannot take files is rejected before
 * anything is read; `signal` aborting (the execute ended) stops the upload before it is sent.
 */
export async function prepareUpload(
  operationId: string,
  req: DiscordRequest,
  specs: FileSpec[],
  options: UploadOptions,
  signal: AbortSignal,
): Promise<DiscordRequest> {
  const kind = UPLOAD_OPERATIONS.get(operationId);
  if (!kind) {
    const supported = [...UPLOAD_OPERATIONS.keys()].join(', ');
    throw new Error(`discord.request: files is not supported for ${operationId} (supported: ${supported})`);
  }
  const sticker = kind === 'sticker';
  if (sticker && specs.length !== 1) throw new Error('discord.request: a sticker takes exactly one file');
  const body = sticker ? stickerFields(req.body) : messageBody(req.body);
  const files: UploadFile[] = [];
  for (const [index, spec] of specs.entries()) {
    signal.throwIfAborted();
    try {
      const file = await loadFile(spec, options, signal);
      files.push(sticker ? { ...file, key: 'file' } : file);
    } catch (err) {
      throw new Error(`discord.request: files[${index}]: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  signal.throwIfAborted();
  return { ...req, body, files, appendToFormData: sticker };
}
