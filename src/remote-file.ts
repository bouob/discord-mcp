// Remote files for uploads, emojis and stickers. Handing a URL string to discord.js makes it fetch from this host,
// so a prompt-injected agent could read internal services (cloud metadata, localhost admin pages) and post the
// response to Discord. Every connection here is checked against private, loopback and link-local ranges.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';

const BLOCKED = new net.BlockList();
for (const [prefix, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED.addSubnet(prefix, bits, 'ipv4');
for (const [prefix, bits] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(prefix, bits, 'ipv6');

export interface RemoteFileOptions {
  isBlocked?: (ip: string) => boolean;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
}

export interface RemoteFile {
  data: Buffer;
  name: string;
}

// IPv4-mapped IPv6 (::ffff:a.b.c.d or ::ffff:7f00:1) is judged as the IPv4 address it carries.
function unmapIPv4(ip: string): string | null {
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

export function isBlockedAddress(ip: string): boolean {
  const mapped = unmapIPv4(ip);
  if (mapped) return BLOCKED.check(mapped, 'ipv4');
  const family = net.isIP(ip);
  if (family === 0) return true;
  return BLOCKED.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

// Checked at connect time, so a DNS answer that changes between check and connect (rebinding) is still caught.
function guardedLookup(isBlocked: (ip: string) => boolean): net.LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0);
      const list = addresses as dns.LookupAddress[];
      const bad = list.find((a) => isBlocked(a.address));
      if (bad || list.length === 0) {
        return callback(new Error(`Blocked address for ${hostname}: ${bad?.address ?? '(none)'}`), '', 0);
      }
      if (options.all) return (callback as (e: null, a: dns.LookupAddress[]) => void)(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

export function isRemoteUrl(input: string): boolean {
  return /^https?:\/\//i.test(input);
}

export async function fetchRemoteFile(input: string, options: RemoteFileOptions = {}): Promise<RemoteFile> {
  const isBlocked = options.isBlocked ?? isBlockedAddress;
  const maxRedirects = options.maxRedirects ?? 5;
  let url = new URL(input);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`Unsupported URL scheme: ${url.protocol}`);
    // IP literals skip DNS, so the lookup hook never sees them.
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isBlocked(host)) throw new Error(`Blocked address: ${host}`);
    const res = await requestOnce(url, isBlocked, options);
    if (res.redirect) {
      url = new URL(res.redirect, url);
      continue;
    }
    return { data: res.data!, name: path.posix.basename(decodeURIComponent(url.pathname)) || 'file' };
  }
  throw new Error(`Too many redirects (max ${maxRedirects})`);
}

function requestOnce(
  url: URL,
  isBlocked: (ip: string) => boolean,
  options: RemoteFileOptions,
): Promise<{ redirect?: string; data?: Buffer }> {
  const maxBytes = options.maxBytes ?? 25 * 1024 * 1024;
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const { signal, timeoutMs = 10_000 } = options;
    const req = client.get(url, { lookup: guardedLookup(isBlocked), timeout: timeoutMs, signal }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: res.headers.location });
      }
      if (status < 200 || status >= 300) {
        res.resume();
        return reject(new Error(`Download failed with status ${status}`));
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          // Reject first: an error passed to destroy() here would not reach the 'error' listeners below.
          reject(new Error(`File larger than ${maxBytes} bytes`));
          return res.destroy();
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ data: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Download timed out')));
    req.on('error', reject);
  });
}
