// Allowlist CONNECT proxy: API/worker may reach only api.telegram.org:443.
// HTTPS CONNECT does not expose bot tokens. Never log request targets beyond host:port.
import dns from 'node:dns/promises';
import net from 'node:net';

export const TELEGRAM_EGRESS_HOST = 'api.telegram.org';
export const TELEGRAM_EGRESS_PORT = 443;
const LISTEN_PORT = Number(process.env.STUDIO_TELEGRAM_EGRESS_PORT ?? 8080);
const HEADER_LIMIT = 8192;

export function parseConnectTarget(headerText) {
  const line = headerText.split('\r\n')[0] ?? '';
  const match = /^CONNECT ([^:\s]+):(\d+) HTTP\/1\.[01]$/i.exec(line);
  if (!match) return null;
  return { host: match[1].toLowerCase(), port: Number(match[2]) };
}

export function isAllowedTelegramTarget(target) {
  return Boolean(target && target.host === TELEGRAM_EGRESS_HOST && target.port === TELEGRAM_EGRESS_PORT);
}

function reject(client, status, reason) {
  client.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
}

export function createTelegramEgressServer({ lookup = defaultLookup, connect = net.connect } = {}) {
  return net.createServer((client) => {
    let buffer = Buffer.alloc(0);
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) {
        if (buffer.length > HEADER_LIMIT) client.destroy();
        return;
      }
      client.off('data', onData);
      const header = buffer.subarray(0, end).toString('latin1');
      const rest = buffer.subarray(end + 4);
      const target = parseConnectTarget(header);
      if (!target) {
        reject(client, 405, 'Method Not Allowed');
        return;
      }
      if (!isAllowedTelegramTarget(target)) {
        console.error('Rejected CONNECT ' + target.host + ':' + target.port);
        reject(client, 403, 'Forbidden');
        return;
      }
      lookup(TELEGRAM_EGRESS_HOST)
        .then((address) => {
          const upstream = connect(TELEGRAM_EGRESS_PORT, address, () => {
            client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            if (rest.length) upstream.write(rest);
            upstream.pipe(client);
            client.pipe(upstream);
          });
          upstream.on('error', () => client.destroy());
          client.on('error', () => upstream.destroy());
        })
        .catch(() => reject(client, 502, 'Bad Gateway'));
    };
    client.on('data', onData);
    client.on('error', () => undefined);
  });
}

async function defaultLookup(host) {
  const result = await dns.lookup(host, { family: 4 });
  return result.address;
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('telegram-egress.mjs');
if (isDirectRun) {
  const server = createTelegramEgressServer();
  server.listen(LISTEN_PORT, '0.0.0.0', () => {
    console.log('Telegram egress listening');
  });
}
