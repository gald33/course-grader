// A proxy for the site test's browser that only lets it reach the public internet.
//
// The test runs on the operator's own computer. A team's page could redirect to, or
// quietly load, http://localhost or the router at 192.168.x.x, and that would end up in
// the report. Checking the team's link is not enough, and page.route() does not see the
// later hops of a redirect, so every connection the browser makes comes through here:
// the name is looked up once, every address it has must be public, and the connection
// goes to the address that was checked.
import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blocked.addSubnet(address, prefix, 'ipv4');
// Only 2000::/3 is public; of that, 2002::/16 (6to4) and 2001:db8::/32 are not places to go.
const publicV6 = new net.BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2001::', 32, 'ipv6');

export function isPublic(address) {
  const kind = net.isIP(address);
  if (kind === 4) return !blocked.check(address, 'ipv4');
  return kind === 6 && publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

/** The one checked address to connect to; throws for anything that is not public. */
export async function publicAddress(host, lookup = (h) => dnsLookup(h, { all: true })) {
  const name = host.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (/^(localhost|.*\.(localhost|local|internal|lan|home|home\.arpa))$/i.test(name) || (!net.isIP(name) && !name.includes('.'))) throw new Error(`${host} is a local name`);
  const found = net.isIP(name) ? [{ address: name }] : await lookup(name);
  if (!found.length) throw new Error(`${host} has no address`);
  for (const { address } of found) if (!isPublic(address)) throw new Error(`${host} is a private address`);
  return found[0].address;
}

/**
 * Starts the proxy. `upstream` is a proxy this computer itself must go through, if any; it is
 * given the address that was checked, not the name, so it cannot look up another one.
 * `upstreamResolves` hands it the name instead, unchecked beyond local names and plain
 * addresses: only for a throwaway container whose proxy works by name.
 */
export async function startGuardedProxy({ lookup, upstream = process.env.HTTPS_PROXY, upstreamResolves = false, onRefused = () => {} } = {}) {
  const resolve = async (host) => {
    try {
      if (!upstream || !upstreamResolves) return await publicAddress(host, lookup);
      const name = host.replace(/^\[|\]$/g, '');
      await publicAddress(name, async () => [{ address: '8.8.8.8' }]); // refuses local names and private addresses
      return host;
    } catch (e) {
      onRefused(host, e.message);
      throw e;
    }
  };
  const open = async (host, port) => {
    const address = await resolve(host);
    if (!upstream) return net.connect({ host: address, port });
    const via = new URL(upstream);
    const socket = (via.protocol === 'https:' ? tls : net).connect({ host: via.hostname, port: Number(via.port || 80) });
    const auth = via.username ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(via.username)}:${decodeURIComponent(via.password)}`).toString('base64')}\r\n` : '';
    const target = `${net.isIP(address) === 6 ? `[${address}]` : address}:${port}`;
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`);
    await new Promise((done, fail) => {
      let head = '';
      const read = (chunk) => {
        head += chunk.toString('latin1');
        const end = head.indexOf('\r\n\r\n');
        if (end < 0) return;
        socket.off('data', read);
        if (!/^HTTP\/1\.[01] 200/.test(head)) { fail(new Error('the upstream proxy refused')); return; }
        const rest = Buffer.from(head.slice(end + 4), 'latin1');
        if (rest.length) socket.unshift(rest);
        done();
      };
      socket.on('data', read);
      socket.once('error', fail);
      socket.once('close', () => fail(new Error('the upstream proxy closed')));
    });
    return socket;
  };

  const server = http.createServer(async (req, res) => {
    // Plain http:// pages arrive here with the full address.
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'http:') throw new Error('only http here');
      const socket = await open(url.hostname, Number(url.port || 80));
      const out = http.request({ createConnection: () => socket, method: req.method, path: url.pathname + url.search, headers: { ...req.headers, host: url.host, connection: 'close' } }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      out.on('error', () => res.destroy());
      req.pipe(out);
    } catch {
      res.writeHead(403).end('Refused by the site test: not a public address');
    }
  });
  server.on('connect', async (req, client, head) => {
    client.on('error', () => {});
    try {
      const url = new URL(`http://${req.url}`);
      const socket = await open(url.hostname, Number(url.port || 443));
      socket.on('error', () => client.destroy());
      client.on('close', () => socket.destroy());
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) socket.write(head);
      socket.pipe(client).pipe(socket);
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  // Chromium sends localhost around any proxy unless told not to.
  return { proxy: { server: `http://127.0.0.1:${server.address().port}`, bypass: '<-loopback>' }, close: () => { server.closeAllConnections(); server.close(); } };
}
