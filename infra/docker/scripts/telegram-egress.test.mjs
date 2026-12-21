import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createTelegramEgressServer, isAllowedTelegramTarget, parseConnectTarget } from './telegram-egress.mjs';

test('CONNECT parser accepts only host:port form', () => {
  assert.deepEqual(parseConnectTarget('CONNECT api.telegram.org:443 HTTP/1.1\r\nHost: api.telegram.org:443'), {
    host: 'api.telegram.org',
    port: 443,
  });
  assert.equal(parseConnectTarget('GET https://api.telegram.org/ HTTP/1.1'), null);
  assert.equal(isAllowedTelegramTarget({ host: 'api.telegram.org', port: 443 }), true);
  assert.equal(isAllowedTelegramTarget({ host: 'example.com', port: 443 }), false);
  assert.equal(isAllowedTelegramTarget({ host: 'api.telegram.org', port: 80 }), false);
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function connectRequest(port, target) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('latin1')));
    socket.setTimeout(2000, () => {
      socket.destroy();
      reject(new Error('timeout'));
    });
  });
}

test('proxy rejects non-Telegram CONNECT and allows Telegram CONNECT', async () => {
  const upstream = net.createServer((socket) => socket.end());
  const upstreamPort = await listen(upstream);
  const proxy = createTelegramEgressServer({
    lookup: async () => '127.0.0.1',
    connect: (_port, _host, cb) => net.connect(upstreamPort, '127.0.0.1', cb),
  });
  const proxyPort = await listen(proxy);
  try {
    const denied = await connectRequest(proxyPort, 'example.com:443');
    assert.match(denied, /^HTTP\/1.1 403 /);
    const allowed = await new Promise((resolve, reject) => {
      const socket = net.connect(proxyPort, '127.0.0.1', () => {
        socket.write('CONNECT api.telegram.org:443 HTTP/1.1\r\nHost: api.telegram.org:443\r\n\r\n');
      });
      socket.on('data', (chunk) => {
        resolve(chunk.toString('latin1'));
        socket.end();
      });
      socket.on('error', reject);
    });
    assert.match(allowed, /^HTTP\/1.1 200 /);
  } finally {
    proxy.close();
    upstream.close();
  }
});
