import { randomBytes, createHash, scrypt, timingSafeEqual, randomInt } from 'node:crypto';
import { promisify } from 'node:util';
import { get, all, run } from './db.js';

export const PROD = process.env.NODE_ENV === 'production';
export const now = () => Date.now();
export const token = (n = 24) => randomBytes(n).toString('base64url');
export const sha = s => createHash('sha256').update(s).digest('hex');
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const fail = (status, message) => { throw new HttpError(status, message); };
export const str = (v, label, max = 200, min = 1) => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) fail(400, `${label} must be ${min}-${max} characters`);
  return v.trim();
};
const kdf = promisify(scrypt);
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await kdf(pw, salt, 64)).toString('hex');
}
export async function checkPassword(pw, stored) {
  const [salt, hash] = (stored || '00:' + '0'.repeat(128)).split(':');
  const out = await kdf(String(pw), Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(out, Buffer.from(hash, 'hex')) && !!stored;
}
const hits = new Map();
export function limit(key, max, windowMs) {
  const t = now(); let h = hits.get(key);
  if (!h || h.reset < t) hits.set(key, h = { n: 0, reset: t + windowMs });
  if (++h.n > max) fail(429, 'Too many attempts. Please wait a little and try again.');
}
setInterval(() => { for (const [k, h] of hits) if (h.reset < now()) hits.delete(k); }, 60000).unref();

// Brevo needs no domain, only one verified sender address. Accepts "Name <a@b.c>" or "a@b.c".
function brevoSender() {
  const from = (process.env.BREVO_SENDER || process.env.EMAIL_FROM || '').trim();
  const m = from.match(/^(.*?)\s*<([^>]+)>$/);
  const email = m ? m[2].trim() : from;
  return email ? { name: m?.[1] || 'Connective Cloud', email } : null;
}
export const integrations = () => ({
  email: !!(process.env.BREVO_API_KEY ? brevoSender() : process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  sms: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM),
  google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.APP_URL),
  ai: !!(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY),
  turn: !!process.env.TURN_URL,
});
// Without a provider, development prints codes to the server terminal; production refuses.
async function deliver(channel, to, text) {
  if (!integrations()[channel]) {
    if (PROD) fail(503, `${channel === 'sms' ? 'SMS' : 'Email'} delivery is not configured on this server`);
    console.log(`[dev ${channel}] to ${to}: ${text}`); return;
  }
  const e = process.env;
  const res = channel === 'email' && e.BREVO_API_KEY
    ? await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': e.BREVO_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ sender: brevoSender(), to: [{ email: to }], subject: 'Your Connective Cloud code', textContent: text }) })
    : channel === 'email'
    ? await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${e.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: e.EMAIL_FROM, to, subject: 'Your Connective Cloud code', text }) })
    : await fetch(`https://api.twilio.com/2010-04-01/Accounts/${e.TWILIO_ACCOUNT_SID}/Messages.json`, { method: 'POST',
        headers: { authorization: 'Basic ' + Buffer.from(`${e.TWILIO_ACCOUNT_SID}:${e.TWILIO_AUTH_TOKEN}`).toString('base64') },
        body: new URLSearchParams({ To: to, From: e.TWILIO_FROM, Body: text }) });
  if (!res.ok) { console.error(channel, 'provider error', res.status, (await res.text()).slice(0, 300)); fail(502, 'Could not send the code. Try again.'); }
}
export async function sendCode(key, channel, to) {
  limit('send:' + to, 5, 3600e3);
  const code = String(randomInt(0, 1e6)).padStart(6, '0');
  await deliver(channel, to, `Connective Cloud code: ${code} (valid for 10 minutes)`);
  run('INSERT OR REPLACE INTO codes(key,hash,expires,attempts) VALUES(?,?,?,0)', key, sha(code), now() + 600e3);
}
export function useCode(key, code) {
  const c = get('SELECT * FROM codes WHERE key=?', key);
  if (!c || c.expires < now() || c.attempts >= 5) fail(400, 'Code expired. Request a new one.');
  if (c.hash !== sha(String(code).trim())) { run('UPDATE codes SET attempts=attempts+1 WHERE key=?', key); fail(400, 'That code is not right'); }
  run('DELETE FROM codes WHERE key=?', key);
}

// ---------- live connections ----------
export const sockets = new Map(); // userId -> Set of connections
export const online = id => sockets.has(id);
export function push(ids, event) {
  const data = JSON.stringify(event);
  for (const id of new Set(ids)) for (const ws of sockets.get(id) || []) ws.send(data);
}
export function notify(userId, type, text, link = '') {
  run('INSERT INTO notifications(user_id,type,text,link,at) VALUES(?,?,?,?,?)', userId, type, text, link, now());
  push([userId], { t: 'notify', type, text, link });
}

// ---------- authorization ----------
export const PERMS = ['send', 'manage_channels', 'manage_members', 'announce', 'manage_server', 'manage_voice'];
export const blocked = (a, b) => !!get('SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)', a, b, b, a);
export function serverAccess(uid, sid) {
  const s = get('SELECT * FROM servers WHERE id=?', sid);
  const m = s && get('SELECT sm.role_id, r.perms, r.rank FROM server_members sm LEFT JOIN roles r ON r.id=sm.role_id WHERE sm.server_id=? AND sm.user_id=?', sid, uid);
  if (!m) fail(404, 'Server not found');
  const owner = s.owner === uid;
  const perms = owner ? PERMS : JSON.parse(m.perms || '[]');
  return { server: s, owner, perms, rank: owner ? 1000 : m.rank || 0, roleId: m.role_id, can: p => perms.includes(p) };
}
// The single gate for every conversation: DMs, groups and server channels.
export function access(uid, convId) {
  const conv = get('SELECT * FROM convs WHERE id=?', convId) || fail(404, 'Conversation not found');
  if (conv.type === 'channel') {
    const sa = serverAccess(uid, conv.server_id);
    const allowed = conv.private_roles ? JSON.parse(conv.private_roles) : null;
    if (allowed && !sa.can('manage_channels') && !allowed.includes(sa.roleId)
      && !get('SELECT 1 FROM tickets WHERE conv_id=? AND user_id=? AND closed=0', convId, uid)) fail(404, 'Channel not found');
    const restricted = ['announcement', 'rules'].includes(conv.kind);
    return { conv, sa, post: sa.can('send') && (!restricted || sa.can('announce')), manage: sa.can('manage_channels') };
  }
  const me = get('SELECT * FROM members WHERE conv_id=? AND user_id=?', convId, uid) || fail(404, 'Conversation not found');
  let post = true;
  if (conv.type === 'dm') {
    const other = get('SELECT user_id FROM members WHERE conv_id=? AND user_id<>?', convId, uid);
    post = !!other && !blocked(uid, other.user_id);
  } else if (conv.admins_only && !me.admin) post = false;
  return { conv, me, post, manage: !!me.admin };
}
export function audience(convId) {
  const conv = get('SELECT * FROM convs WHERE id=?', convId);
  if (!conv) return [];
  if (conv.type !== 'channel') return all('SELECT user_id id FROM members WHERE conv_id=?', convId).map(r => r.id);
  return all('SELECT user_id id FROM server_members WHERE server_id=?', conv.server_id).map(r => r.id)
    .filter(id => { try { access(id, convId); return true; } catch { return false; } });
}
