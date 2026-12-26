import { createHash } from 'node:crypto';
const MAX = 256 * 1024;
// Minimal RFC 6455 server endpoint (text frames, ping/pong, close, fragmentation).
export function acceptWebSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) return socket.destroy();
  const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let buf = Buffer.alloc(0), parts = [], size = 0;
  const ws = { alive: true, onmessage: null, onclose: null };
  const frame = (op, data) => {
    if (socket.destroyed) return;
    const n = data.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    socket.write(Buffer.concat([head, data]));
  };
  ws.send = s => frame(1, Buffer.from(s));
  ws.ping = () => frame(9, Buffer.alloc(0));
  ws.close = () => { frame(8, Buffer.alloc(0)); socket.destroy(); };
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (!masked || len > MAX) return ws.close();
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), body = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) body[i] ^= mask[i % 4];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) return ws.close();
      if (op === 9) frame(10, body);
      else if (op === 10) ws.alive = true;
      else {
        parts.push(body); size += len;
        if (size > MAX) return ws.close();
        if (fin) { const msg = Buffer.concat(parts).toString(); parts = []; size = 0; ws.onmessage?.(msg); }
      }
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => ws.onclose?.());
  return ws;
}
