import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { after, before, test } from 'node:test';

import { isPublic, publicAddress, startGuardedProxy } from './guarded-proxy.mjs';

let secret, hits = 0, port;
before(async () => {
  secret = http.createServer((_, res) => { hits++; res.end('the router password'); });
  await new Promise((done) => secret.listen(0, '127.0.0.1', done));
  port = secret.address().port;
});
after(() => secret.close());

test('only public addresses count as public', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', 'nonsense']) assert.equal(isPublic(a), false, a);
  for (const a of ['8.8.8.8', '172.32.0.1', '140.82.112.3', '2606:4700::1111']) assert.equal(isPublic(a), true, a);
});

test('a name is refused if any of its addresses is private', async () => {
  const says = (...list) => async () => list.map((address) => ({ address }));
  assert.equal(await publicAddress('team.example', says('8.8.8.8')), '8.8.8.8');
  await assert.rejects(publicAddress('team.example', says('8.8.8.8', '192.168.1.1')), /private/);
  await assert.rejects(publicAddress('team.example', says('::1')), /private/);
  for (const name of ['localhost', 'LOCALHOST.', 'a.localhost', 'printer.local', 'router', '[::1]', '127.0.0.1']) await assert.rejects(publicAddress(name, says('8.8.8.8')), undefined, name);
});

const ask = (proxy, first) => new Promise((done) => {
  const at = new URL(proxy.server);
  const socket = net.connect(Number(at.port), at.hostname, () => socket.write(first));
  let got = '';
  socket.on('data', (d) => { got += d; if (/\r\n\r\n/.test(got)) socket.end(); });
  socket.on('close', () => done(got));
});

test('the browser cannot reach this computer through it, by any spelling', async () => {
  const refused = [];
  const guard = await startGuardedProxy({ upstream: undefined, lookup: async () => [{ address: '127.0.0.1' }], onRefused: (host) => refused.push(host) });
  const hosts = ['localhost', '127.0.0.1', '[::1]', '2130706433', '0x7f.1', '127.1', 'rebinds.example', '[::ffff:127.0.0.1]'];
  for (const host of hosts) {
    assert.match(await ask(guard.proxy, `GET http://${host}:${port}/ HTTP/1.1\r\nHost: x\r\n\r\n`), /^HTTP\/1\.1 403/, host);
    assert.match(await ask(guard.proxy, `CONNECT ${host}:${port} HTTP/1.1\r\nHost: x\r\n\r\n`), /^HTTP\/1\.1 403/, host);
  }
  guard.close();
  assert.equal(hits, 0);
  assert.equal(refused.length, hosts.length * 2);
});

test('a proxy in between is told the checked address, never a name it could look up again', async () => {
  const asked = [];
  const upstream = http.createServer();
  upstream.on('connect', (req, socket) => { asked.push(req.url); socket.end('HTTP/1.1 200 OK\r\n\r\n'); });
  await new Promise((done) => upstream.listen(0, '127.0.0.1', done));
  const via = `http://127.0.0.1:${upstream.address().port}`;
  const names = { 'team.example': '8.8.8.8', 'six.example': '2606:4700::1111', 'inside.example': '10.0.0.5' };
  const lookup = async (name) => {
    if (!names[name]) throw Object.assign(new Error('no such name'), { code: 'ENOTFOUND' });
    return [{ address: names[name] }];
  };
  const connect = (guard, host) => ask(guard.proxy, `CONNECT ${host}:443 HTTP/1.1\r\nHost: x\r\n\r\n`);

  const guard = await startGuardedProxy({ upstream: via, lookup });
  assert.match(await connect(guard, 'team.example'), /^HTTP\/1\.1 200/);
  assert.match(await connect(guard, 'six.example'), /^HTTP\/1\.1 200/);
  for (const host of ['inside.example', 'unknown.example', 'localhost', '10.0.0.5']) assert.match(await connect(guard, host), /^HTTP\/1\.1 403/, host);
  guard.close();
  assert.deepEqual(asked, ['8.8.8.8:443', '[2606:4700::1111]:443']);

  const byName = await startGuardedProxy({ upstream: via, lookup, upstreamResolves: true });
  assert.match(await connect(byName, 'unknown.example'), /^HTTP\/1\.1 200/);
  for (const host of ['localhost', '10.0.0.5', '[::1]', 'printer.local', 'router']) assert.match(await connect(byName, host), /^HTTP\/1\.1 403/, host);
  byName.close();
  upstream.close();
  assert.equal(asked.length, 3);
});
