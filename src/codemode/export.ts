// files.export host function: write rows collected in discord_execute to a local CSV or JSON file.
// Writes only inside the export dir and never touches Discord, so it also works in read-only mode.

import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_EXPORT_DIR = path.join(os.tmpdir(), 'discord-mcp-exports');

export type ExportFormat = 'csv' | 'json';

export interface ExportResult {
  path: string;
  format: ExportFormat;
  rows: number;
  bytes: number;
}

// Path separators, Windows-reserved characters and control chars; `..` is checked separately.
const BAD_NAME_RE = /[/\\:*?"<>|\x00-\x1f]/;

type Row = Record<string, unknown>;

function validateRows(rows: unknown): Row[] {
  if (!Array.isArray(rows)) throw new Error('files.export: `rows` must be an array of objects');
  rows.forEach((r, i) => {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) {
      throw new Error(`files.export: rows[${i}] must be a plain object`);
    }
  });
  return rows as Row[];
}

function fileName(name: unknown, format: ExportFormat): string {
  if (name === undefined) return `export-${new Date().toISOString().replace(/[:.]/g, '-')}.${format}`;
  if (typeof name !== 'string' || name.trim() === '' || name.length > 100) {
    throw new Error('files.export: `name` must be a non-empty string of at most 100 chars');
  }
  if (BAD_NAME_RE.test(name) || name.includes('..') || name.startsWith('.')) {
    throw new Error(`files.export: invalid file name "${name}" (no paths, "..", or reserved characters)`);
  }
  return name.toLowerCase().endsWith(`.${format}`) ? name : `${name}.${format}`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Discord content is user-controlled: keep spreadsheet apps from evaluating it as a formula.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Row[]): string {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  const lines = [columns.map(csvCell).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))];
  // BOM so Excel opens UTF-8 (e.g. Chinese channel names) correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}

export async function exportRows(opts: unknown, dir = DEFAULT_EXPORT_DIR): Promise<ExportResult> {
  const o = (opts ?? {}) as { rows?: unknown; format?: unknown; name?: unknown };
  if (o.format !== 'csv' && o.format !== 'json') throw new Error("files.export: `format` must be 'csv' or 'json'");
  const format = o.format;
  const rows = validateRows(o.rows);
  const root = path.resolve(dir);
  const target = path.resolve(root, fileName(o.name, format));
  if (path.dirname(target) !== root) throw new Error('files.export: file must stay inside the export directory');
  const text = format === 'csv' ? toCsv(rows) : `${JSON.stringify(rows, null, 2)}\n`;
  await mkdir(root, { recursive: true });
  try {
    await writeFile(target, text, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`files.export: ${target} already exists`);
    throw err;
  }
  return { path: target, format, rows: rows.length, bytes: Buffer.byteLength(text, 'utf8') };
}
