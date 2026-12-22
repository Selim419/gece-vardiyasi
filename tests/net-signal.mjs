// Local static server plus a minimal PeerJS signalling server, so the real PeerJS library can be
// tested without contacting anything outside this machine. Binds to 127.0.0.1 only.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8' };

function frame(text) {
  const data = Buffer.from(text), n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255])
    : Buffer.from([0x81, 127, 0, 0, 0, 0, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  return Buffer.concat([head, data]);
}

export function serve(port) {
  const clients = new Map(), sockets = new Set();
  const server = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[\\/]+/, '');
    try {
      if (path.includes('..')) throw 0;
      const body = await readFile(join(ROOT, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  const send = (id, message) => clients.get(id)?.write(frame(JSON.stringify(message)));
  server.on('upgrade', (req, socket) => {
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    socket.on('error', () => { });
    socket.on('close', () => { sockets.delete(socket); if (clients.get(id) === socket) clients.delete(id); });
    if (clients.has(id)) return socket.end(frame(JSON.stringify({ type: 'ID-TAKEN' })));
    clients.set(id, socket);
    send(id, { type: 'OPEN' });
    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 2) return;
        const op = buffer[0] & 15;
        let n = buffer[1] & 127, at = 2;
        if (n === 126) { if (buffer.length < 4) return; n = buffer.readUInt16BE(2); at = 4; }
        else if (n === 127) { if (buffer.length < 10) return; n = Number(buffer.readBigUInt64BE(2)); at = 10; }
        if (buffer.length < at + 4 + n) return;
        const mask = buffer.subarray(at, at + 4), data = Buffer.from(buffer.subarray(at + 4, at + 4 + n));
        for (let i = 0; i < n; i++) data[i] ^= mask[i % 4];
        buffer = buffer.subarray(at + 4 + n);
        if (op === 8) return socket.end();
        if (op !== 1) continue;
        const m = JSON.parse(data);
        if (m.type === 'HEARTBEAT' || !m.dst) continue;
        if (clients.has(m.dst)) send(m.dst, { ...m, src: id });
        else if (m.type === 'OFFER') send(id, { type: 'EXPIRE', src: m.dst, dst: id });
      }
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({
    clients,
    drop: id => clients.get(id)?.destroy(),
    close: () => { for (const s of sockets) s.destroy(); server.close(); },
  })));
}
