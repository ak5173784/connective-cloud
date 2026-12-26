import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { get, all, run, UPLOAD_DIR } from './db.js';
import { PROD, now, token, sha, fail, str, hashPassword, checkPassword, limit, sendCode, useCode, integrations, sockets } from './core.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const email = v => { const e = str(v, 'Email', 120).toLowerCase(); if (!EMAIL.test(e)) fail(400, 'Enter a valid email'); return e; };
const phoneNo = v => { const p = String(v || '').replace(/[\s()-]/g, ''); if (!/^\+[1-9]\d{7,14}$/.test(p)) fail(400, 'Enter the phone number with country code, like +919876543210'); return p; };
const password = v => { if (typeof v !== 'string' || v.length < 10 || v.length > 200) fail(400, 'Password must be at least 10 characters'); return v; };

export const me = u => ({ id: u.id, name: u.name, username: u.username, email: u.email, phone: u.phone, phoneVerified: !!u.phone_verified,
  emailVerified: !!u.email_verified, avatar: u.avatar, bio: u.bio, status: u.status, phoneVisibility: u.phone_visibility,
  showPresence: !!u.show_presence, receipts: !!u.receipts, onboarded: !!u.onboarded, e2ee: !!u.e2ee, aiPersonalize: !!u.ai_personalize,
  aiMemory: u.ai_memory, pubkey: u.pubkey, hasPassword: !!u.password, created: u.created });

export function startSession(ctx, userId, remember) {
  const t = token(32), age = remember ? 30 * 864e5 : 864e5;
  run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), userId, String(ctx.req.headers['user-agent'] || '').slice(0, 200), now(), now() + age);
  ctx.res.setHeader('set-cookie', `cc=${t}; HttpOnly; SameSite=Lax; Path=/${PROD || ctx.req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}${remember ? `; Max-Age=${age / 1000}` : ''}`);
}
const dropSockets = uid => { for (const ws of sockets.get(uid) || []) ws.close(); };

export default function auth(route) {
  route('GET /api/config', { open: true }, () => ({ integrations: integrations(),
    ice: [{ urls: 'stun:stun.l.google.com:19302' }, ...(process.env.TURN_URL ? [{ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_PASSWORD }] : [])] }));

  route('POST /api/signup', { open: true }, async ctx => {
    limit('signup:' + ctx.ip, 20, 3600e3);
    const b = ctx.body;
    const name = str(b.name, 'Full name', 80), mail = email(b.email), ph = phoneNo(b.phone), pw = password(b.password);
    const username = str(b.username, 'Username', 24, 3).toLowerCase();
    if (!/^[a-z0-9_.]+$/.test(username)) fail(400, 'Username can use letters, numbers, dot and underscore');
    if (b.confirm !== pw) fail(400, 'Passwords do not match');
    if (b.terms !== true) fail(400, 'Please accept the terms and privacy policy');
    if (get('SELECT 1 FROM users WHERE username=?', username)) fail(409, 'That username is taken');
    if (get('SELECT 1 FROM users WHERE email=?', mail)) fail(409, 'An account with that email already exists');
    const hash = await hashPassword(pw);
    const id = Number(run('INSERT INTO users(name,username,email,phone,password,created) VALUES(?,?,?,?,?,?)', name, username, mail, ph, hash, now()).lastInsertRowid);
    run('INSERT INTO consents(user_id,kind,granted,version,at) VALUES(?,?,1,?,?)', id, 'terms', '1', now());
    startSession(ctx, id, true);
    await sendCode('email:' + id, 'email', mail);
    return { ok: true };
  });

  route('POST /api/login', { open: true }, async ctx => {
    const idf = str(ctx.body.identifier, 'Email or phone', 120).toLowerCase();
    limit('login:' + ctx.ip, 30, 900e3); limit('login:' + idf, 10, 900e3);
    const u = idf.includes('@') ? get('SELECT * FROM users WHERE email=?', idf) : get('SELECT * FROM users WHERE phone=? AND phone_verified=1', idf.replace(/[\s()-]/g, ''));
    if (!(await checkPassword(ctx.body.password, u?.password))) fail(401, 'Wrong sign-in details');
    startSession(ctx, u.id, !!ctx.body.remember);
    return { ok: true };
  });

  // Passwordless sign-in for an already verified phone. Same reply whether or not the number exists.
  route('POST /api/phone-login/start', { open: true }, async ctx => {
    limit('plogin:' + ctx.ip, 10, 900e3);
    const ph = phoneNo(ctx.body.phone);
    if (!integrations().sms && PROD) fail(503, 'SMS is not configured on this server');
    const u = get('SELECT id FROM users WHERE phone=? AND phone_verified=1', ph);
    if (u) await sendCode('plogin:' + ph, 'sms', ph);
    return { ok: true };
  });
  route('POST /api/phone-login/verify', { open: true }, ctx => {
    limit('plogin:' + ctx.ip, 10, 900e3);
    const ph = phoneNo(ctx.body.phone);
    useCode('plogin:' + ph, ctx.body.code);
    startSession(ctx, get('SELECT id FROM users WHERE phone=? AND phone_verified=1', ph).id, true);
    return { ok: true };
  });

  route('POST /api/reset/start', { open: true }, async ctx => {
    limit('reset:' + ctx.ip, 10, 900e3);
    const mail = email(ctx.body.email);
    if (get('SELECT 1 FROM users WHERE email=?', mail)) await sendCode('reset:' + mail, 'email', mail);
    return { ok: true };
  });
  route('POST /api/reset/finish', { open: true }, async ctx => {
    limit('reset:' + ctx.ip, 10, 900e3);
    const mail = email(ctx.body.email), pw = password(ctx.body.password);
    useCode('reset:' + mail, ctx.body.code);
    const u = get('SELECT id FROM users WHERE email=?', mail);
    run('UPDATE users SET password=?, email_verified=1 WHERE id=?', await hashPassword(pw), u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id); dropSockets(u.id);
    return { ok: true };
  });

  route('GET /api/google', { open: true }, ctx => {
    if (!integrations().google) fail(503, 'Google sign-in is not configured');
    const state = token(16);
    ctx.res.writeHead(302, { 'set-cookie': `gstate=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${PROD ? '; Secure' : ''}`,
      location: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID,
        redirect_uri: process.env.APP_URL + '/api/google/callback', response_type: 'code', scope: 'openid email profile', state }) });
    ctx.res.end();
  });
  route('GET /api/google/callback', { open: true }, async ctx => {
    if (!ctx.query.state || ctx.query.state !== ctx.cookies.gstate) fail(400, 'Sign-in expired, try again');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code: ctx.query.code,
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: process.env.APP_URL + '/api/google/callback', grant_type: 'authorization_code' }) });
    if (!r.ok) fail(401, 'Google sign-in failed');
    // The ID token comes straight from Google over TLS, so its payload can be trusted here.
    const p = JSON.parse(Buffer.from((await r.json()).id_token.split('.')[1], 'base64url'));
    if (!p.email_verified) fail(401, 'Google email is not verified');
    const mail = p.email.toLowerCase();
    let u = get('SELECT * FROM users WHERE email=?', mail);
    if (u && !u.email_verified) { // someone registered this address without proving it: lock them out
      run('UPDATE users SET password=NULL, phone=NULL, phone_verified=0, pubkey=NULL, email_verified=1 WHERE id=?', u.id);
      run('DELETE FROM sessions WHERE user_id=?', u.id); dropSockets(u.id);
    }
    if (!u) {
      const id = run('INSERT INTO users(name,username,email,email_verified,created) VALUES(?,?,?,1,?)', p.name || mail.split('@')[0], 'user_' + token(6).toLowerCase(), mail, now()).lastInsertRowid;
      u = { id: Number(id) };
    }
    startSession(ctx, u.id, true);
    ctx.res.writeHead(302, { location: '/' }); ctx.res.end();
  });

  // ---- signed in ----
  route('GET /api/me', { unverified: true }, ctx => me(ctx.user));
  route('POST /api/logout', { unverified: true }, ctx => { run('DELETE FROM sessions WHERE hash=?', ctx.sessionHash); dropSockets(ctx.user.id); return { ok: true }; });
  route('POST /api/verify-email', { unverified: true }, ctx => {
    useCode('email:' + ctx.user.id, ctx.body.code);
    run('UPDATE users SET email_verified=1 WHERE id=?', ctx.user.id); return { ok: true };
  });
  route('POST /api/verify-email/resend', { unverified: true }, async ctx => { await sendCode('email:' + ctx.user.id, 'email', ctx.user.email); return { ok: true }; });
  route('POST /api/phone/start', {}, async ctx => {
    const ph = phoneNo(ctx.body.phone);
    await sendCode(`phone:${ctx.user.id}:${ph}`, 'sms', ph); return { ok: true };
  });
  route('POST /api/phone/verify', {}, ctx => {
    const ph = phoneNo(ctx.body.phone);
    useCode(`phone:${ctx.user.id}:${ph}`, ctx.body.code);
    run('UPDATE users SET phone_verified=0 WHERE phone=?', ph); // the current holder of the number wins
    run('UPDATE users SET phone=?, phone_verified=1 WHERE id=?', ph, ctx.user.id); return { ok: true };
  });

  route('PATCH /api/me', {}, ctx => {
    const b = ctx.body, set = (col, v) => run(`UPDATE users SET ${col}=? WHERE id=?`, v, ctx.user.id);
    if ('name' in b) set('name', str(b.name, 'Name', 80));
    if ('bio' in b) set('bio', str(b.bio, 'Bio', 300, 0));
    if ('status' in b) set('status', str(b.status, 'Status', 80, 0));
    if ('aiMemory' in b) set('ai_memory', str(b.aiMemory, 'AI memory', 2000, 0));
    if ('phoneVisibility' in b) set('phone_visibility', ['everyone', 'contacts', 'nobody'].includes(b.phoneVisibility) ? b.phoneVisibility : fail(400, 'Bad value'));
    if ('showPresence' in b) set('show_presence', b.showPresence ? 1 : 0);
    if ('receipts' in b) set('receipts', b.receipts ? 1 : 0);
    if ('onboarded' in b) set('onboarded', 1);
    if ('avatar' in b) {
      if (b.avatar && !get('SELECT 1 FROM files WHERE id=? AND owner=? AND public=1', b.avatar, ctx.user.id)) fail(400, 'Bad picture');
      set('avatar', b.avatar || null);
    }
    for (const [key, col, kind] of [['e2ee', 'e2ee', 'encryption'], ['aiPersonalize', 'ai_personalize', 'ai_personalization']]) {
      if (!(key in b) || !!b[key] === !!ctx.user[col]) continue;
      set(col, b[key] ? 1 : 0);
      run('INSERT INTO consents(user_id,kind,granted,version,at) VALUES(?,?,?,?,?)', ctx.user.id, kind, b[key] ? 1 : 0, '1', now());
      if (col === 'ai_personalize' && !b[key]) run('DELETE FROM donations WHERE user_id=?', ctx.user.id);
    }
    return me(get('SELECT * FROM users WHERE id=?', ctx.user.id));
  });
  route('PUT /api/me/key', {}, ctx => { run('UPDATE users SET pubkey=? WHERE id=?', str(ctx.body.pubkey, 'Key', 600), ctx.user.id); return { ok: true }; });
  route('POST /api/me/password', {}, async ctx => {
    limit('pw:' + ctx.user.id, 8, 900e3);
    if (ctx.user.password && !(await checkPassword(ctx.body.current, ctx.user.password))) fail(401, 'Current password is wrong');
    run('UPDATE users SET password=? WHERE id=?', await hashPassword(password(ctx.body.password)), ctx.user.id);
    run('DELETE FROM sessions WHERE user_id=? AND hash<>?', ctx.user.id, ctx.sessionHash); return { ok: true };
  });
  route('GET /api/me/devices', {}, ctx => all('SELECT substr(hash,1,16) id, agent, created, hash=? current FROM sessions WHERE user_id=? AND expires>? ORDER BY created DESC', ctx.sessionHash, ctx.user.id, now()));
  route('DELETE /api/me/devices/:id', {}, ctx => { run('DELETE FROM sessions WHERE user_id=? AND substr(hash,1,16)=?', ctx.user.id, ctx.params.id); dropSockets(ctx.user.id); return { ok: true }; });
  route('GET /api/me/export', {}, ctx => {
    const id = ctx.user.id, q = sql => all(sql, id);
    return { exportedAt: new Date().toISOString(), profile: me(ctx.user), consents: q('SELECT kind,granted,version,at FROM consents WHERE user_id=?'),
      messagesSent: q('SELECT conv_id,body,encrypted,at FROM messages WHERE sender=? AND deleted=0'),
      contacts: q('SELECT u.username,c.status FROM contacts c JOIN users u ON u.id=c.b WHERE c.a=?'),
      servers: q('SELECT s.name FROM server_members m JOIN servers s ON s.id=m.server_id WHERE m.user_id=?'),
      files: q('SELECT name,mime,size,at FROM files WHERE owner=?'),
      aiConversations: q('SELECT c.title,m.role,m.body,m.at FROM ai_messages m JOIN ai_chats c ON c.id=m.chat_id WHERE c.user_id=?') };
  });
  route('DELETE /api/me', {}, async ctx => {
    limit('pw:' + ctx.user.id, 8, 900e3);
    const ok = ctx.user.password ? await checkPassword(ctx.body.password, ctx.user.password) : ctx.body.password === ctx.user.username;
    if (!ok) fail(401, 'Confirmation is wrong');
    for (const f of all('SELECT path FROM files WHERE owner=?', ctx.user.id)) try { unlinkSync(join(UPLOAD_DIR, f.path)); } catch {}
    dropSockets(ctx.user.id);
    run("DELETE FROM convs WHERE type='dm' AND id IN (SELECT conv_id FROM members WHERE user_id=?)", ctx.user.id);
    run('DELETE FROM users WHERE id=?', ctx.user.id); return { ok: true };
  });
}
