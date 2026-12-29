import http from 'node:http';
import { createReadStream, statSync, existsSync, readFileSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
if (existsSync('.env')) process.loadEnvFile('.env');

const { get, all, run, UPLOAD_DIR } = await import('./db.js');
const { HttpError, fail, sha, now, sockets, push, access, audience } = await import('./core.js');
const { default: auth } = await import('./auth.js');
const { default: chat, publishDue } = await import('./chat.js');
const { default: servers } = await import('./servers.js');
const { default: ai } = await import('./ai.js');
const { handleCall, leave } = await import('./calls.js');
const { default: apps } = await import('./apps.js');
const { acceptWebSocket } = await import('./ws.js');

const routes = [];
const route = (spec, opts, handler) => {
  const [method, path] = spec.split(' ');
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([\\w-]+)')) + '$');
  routes.push({ method, re, keys, opts, handler });
};
[auth, chat, servers, ai, apps].forEach(m => m(route));

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(c => c[1]));
function session(req) {
  const t = cookies(req).cc; if (!t) return null;
  const s = get('SELECT * FROM sessions WHERE hash=? AND expires>?', sha(t), now());
  return s && { user: get('SELECT * FROM users WHERE id=?', s.user_id), hash: s.hash };
}
function json(res, status, data) { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); }
async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { if ((size += c.length) > 100_000) fail(413, 'Request too large'); chunks.push(c); }
  if (!size) return {};
  try { const v = JSON.parse(Buffer.concat(chunks)); if (v && typeof v === 'object') return v; } catch {}
  fail(400, 'Invalid JSON');
}
function serveFile(req, res, id, user) {
  const f = get('SELECT * FROM files WHERE id=?', id) || fail(404, 'Not found');
  const allowed = f.public || f.owner === user.id || all('SELECT conv_id FROM messages WHERE file_id=? AND deleted=0 AND published=1', f.id)
    .some(m => { try { access(user.id, m.conv_id); return true; } catch { return false; } });
  if (!allowed) fail(404, 'Not found');
  const inline = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|audio\/[\w.+-]+)(;.*)?$/.test(f.mime);
  const path = join(UPLOAD_DIR, f.path), size = statSync(path).size;
  const head = { 'content-type': inline ? f.mime : 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'accept-ranges': 'bytes',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` };
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && size) {
    const start = r[1] ? +r[1] : Math.max(0, size - +r[2]), end = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    if (start > end) { res.writeHead(416); return res.end(); }
    res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': size }); createReadStream(path).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/files/')) {
      const s = session(req);
      const file = /^\/files\/(\d+)$/.exec(url.pathname);
      if (file) { if (!s) fail(401, 'Sign in first'); return serveFile(req, res, +file[1], s.user); }
      const hit = routes.find(r => r.method === req.method && r.re.test(url.pathname)) || fail(404, 'Not found');
      // Cross-site pages cannot set this header without a CORS preflight, which we never allow.
      if (req.method !== 'GET' && req.headers['x-cc'] !== '1') fail(403, 'Bad request origin');
      if (!hit.opts.open) {
        if (!s) fail(401, 'Sign in first');
        if (!hit.opts.unverified && !s.user.email_verified) fail(403, 'Verify your email first');
      }
      const values = hit.re.exec(url.pathname).slice(1);
      const ip = process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : req.socket.remoteAddress;
      const ctx = { req, res, ip, user: s?.user, sessionHash: s?.hash, cookies: cookies(req), query: Object.fromEntries(url.searchParams),
        params: Object.fromEntries(hit.keys.map((k, i) => [k, values[i]])), body: hit.opts.raw || req.method === 'GET' ? {} : await readJson(req) };
      const out = await hit.handler(ctx);
      if (!res.headersSent) json(res, 200, out);
      return;
    }
    let path = join(PUBLIC, normalize(url.pathname));
    if (!path.startsWith(PUBLIC) || !existsSync(path) || !statSync(path).isFile()) path = join(PUBLIC, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(readFileSync(path));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(req.method, req.url.split('?')[0], e);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Something went wrong' : e.message });
  }
});

server.on('upgrade', (req, socket) => {
  const s = session(req);
  let sameOrigin = false; try { sameOrigin = new URL(req.headers.origin).host === req.headers.host; } catch {}
  if (req.url !== '/ws' || !s?.user.email_verified || !sameOrigin) return socket.destroy();
  const ws = acceptWebSocket(req, socket); if (!ws) return;
  const uid = ws.uid = s.user.id;
  if (!sockets.has(uid)) sockets.set(uid, new Set());
  sockets.get(uid).add(ws);
  const presence = () => push(all('SELECT b id FROM contacts WHERE a=?', uid).map(r => r.id), { t: 'presence' });
  presence();
  // Everything waiting for this user counts as delivered now.
  for (const m of all('SELECT conv_id, last_delivered FROM members WHERE user_id=?', uid)) {
    const last = get('SELECT MAX(id) n FROM messages WHERE conv_id=? AND published=1', m.conv_id).n || 0;
    if (last > m.last_delivered) { run('UPDATE members SET last_delivered=? WHERE conv_id=? AND user_id=?', last, m.conv_id, uid); push(audience(m.conv_id), { t: 'receipt', conv: m.conv_id }); }
  }
  let count = 0; const reset = setInterval(() => count = 0, 10000);
  ws.onmessage = raw => {
    if (++count > 400) return ws.close();
    try {
      const m = JSON.parse(raw);
      if (m.t === 'typing') { const a = access(uid, +m.conv); if (a.post) push(audience(a.conv.id).filter(i => i !== uid), { t: 'typing', conv: a.conv.id, name: get('SELECT name FROM users WHERE id=?', uid).name }); }
      else if (String(m.t).startsWith('call:')) handleCall(ws, m);
    } catch (e) { if (e instanceof HttpError) ws.send(JSON.stringify({ t: 'toast', text: e.message })); else console.error('ws', e); }
  };
  ws.onclose = () => {
    clearInterval(reset); leave(ws);
    sockets.get(uid)?.delete(ws);
    if (!sockets.get(uid)?.size) { sockets.delete(uid); run('UPDATE users SET last_seen=? WHERE id=?', now(), uid); presence(); }
  };
});
setInterval(() => { for (const set of sockets.values()) for (const ws of set) { if (!ws.alive) ws.close(); else { ws.alive = false; ws.ping(); } } }, 30000).unref();
setInterval(() => { publishDue(); run('DELETE FROM sessions WHERE expires<?', now()); }, 5000).unref();

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Connective Cloud running on http://localhost:${port}`));
