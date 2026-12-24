import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchRemoteFile, isBlockedAddress } from '../src/remote-file.js';
import { resolveUploadSource } from '../src/upload-path.js';

let server: http.Server;
let base: string;
// The test server lives on loopback, so these tests allow exactly 127.0.0.1 and keep every other default block.
const allowLoopback = { isBlocked: (ip: string) => ip !== '127.0.0.1' && isBlockedAddress(ip) };

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/img/cat.png') return res.end('PNGDATA');
    if (url.pathname === '/to-metadata') {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
      return res.end();
    }
    if (url.pathname === '/to-v6-loopback') {
      res.writeHead(301, { location: 'http://[::1]/' });
      return res.end();
    }
    if (url.pathname === '/to-cat') {
      res.writeHead(302, { location: '/img/cat.png' });
      return res.end();
    }
    if (url.pathname === '/loop') {
      res.writeHead(302, { location: '/loop' });
      return res.end();
    }
    if (url.pathname === '/big') return res.end(Buffer.alloc(2048));
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

test('private, loopback, link-local and mapped addresses are blocked', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'not-an-ip']) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
});

test('loopback is refused by default, by IP literal and by hostname', async () => {
  await assert.rejects(fetchRemoteFile(`${base}/img/cat.png`), /Blocked address/);
  const port = new URL(base).port;
  await assert.rejects(fetchRemoteFile(`http://localhost:${port}/img/cat.png`), /Blocked address/);
  await assert.rejects(fetchRemoteFile(`http://[::1]:${port}/img/cat.png`), /Blocked address/);
});

test('an allowed host downloads the file and names it from the path', async () => {
  const file = await fetchRemoteFile(`${base}/img/cat.png?x=1`, allowLoopback);
  assert.equal(file.data.toString(), 'PNGDATA');
  assert.equal(file.name, 'cat.png');
});

test('redirects are followed but each hop is checked again', async () => {
  assert.equal((await fetchRemoteFile(`${base}/to-cat`, allowLoopback)).data.toString(), 'PNGDATA');
  await assert.rejects(fetchRemoteFile(`${base}/to-metadata`, allowLoopback), /Blocked address: 169\.254\.169\.254/);
  await assert.rejects(fetchRemoteFile(`${base}/to-v6-loopback`, allowLoopback), /Blocked address: ::1/);
  await assert.rejects(fetchRemoteFile(`${base}/loop`, allowLoopback), /Too many redirects/);
});

test('oversized bodies and error statuses are rejected', async () => {
  await assert.rejects(fetchRemoteFile(`${base}/big`, { ...allowLoopback, maxBytes: 1024 }), /larger than 1024/);
  await assert.rejects(fetchRemoteFile(`${base}/missing`, allowLoopback), /status 404/);
});

test('resolveUploadSource downloads URLs here instead of passing them to discord.js', async () => {
  await assert.rejects(resolveUploadSource('http://169.254.169.254/latest/meta-data/', undefined), /Blocked address/);
  const src = await resolveUploadSource(`${base}/img/cat.png`, undefined, allowLoopback);
  assert.ok(Buffer.isBuffer(src.data));
  assert.equal(src.name, 'cat.png');
});

test('resolveUploadSource keeps local paths behind the upload directory', async () => {
  await assert.rejects(resolveUploadSource('C:/Users/someone/.ssh/id_rsa', undefined), /disabled/);
  await assert.rejects(resolveUploadSource('/etc/passwd', undefined), /disabled/);
});
