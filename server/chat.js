import { checkWords } from './apps.js';
import { createWriteStream, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { get, all, run, UPLOAD_DIR } from './db.js';
import { now, token, fail, str, limit, push, notify, online, access, audience, blocked, serverAccess } from './core.js';
import { askAI } from './ai.js';

const MAX_UPLOAD = 25 * 1024 * 1024;
export function publicUser(viewer, u) {
  const friend = !!get("SELECT 1 FROM contacts WHERE a=? AND b=? AND status='accepted'", viewer, u.id);
  const showPhone = u.phone_verified && (u.phone_visibility === 'everyone' || (u.phone_visibility === 'contacts' && friend));
  const seen = u.show_presence && friend && !blocked(viewer, u.id);
  return { id: u.id, name: get('SELECT name FROM nicknames WHERE owner=? AND other=?', viewer, u.id)?.name || u.name, username: u.username,
    avatar: u.avatar, bio: u.bio, status: u.status, phone: showPhone ? u.phone : null, online: seen ? online(u.id) : false,
    lastSeen: seen ? u.last_seen : null, pubkey: u.pubkey, friend, created: u.created };
}
const user = (viewer, id) => publicUser(viewer, get('SELECT * FROM users WHERE id=?', id));

function convView(uid, c) {
  const me = get('SELECT * FROM members WHERE conv_id=? AND user_id=?', c.id, uid);
  const members = all('SELECT m.user_id, m.admin, m.last_read, m.last_delivered, u.receipts FROM members m JOIN users u ON u.id=m.user_id WHERE conv_id=?', c.id)
    .map(m => ({ ...user(uid, m.user_id), admin: !!m.admin, lastRead: m.receipts ? m.last_read : 0, lastDelivered: m.last_delivered }));
  const other = c.type === 'dm' ? members.find(m => m.id !== uid) : null;
  const last = get('SELECT id,body,encrypted,deleted,file_id,sender,at FROM messages WHERE conv_id=? AND published=1 ORDER BY id DESC LIMIT 1', c.id);
  return { id: c.id, type: c.type, name: other?.name ?? c.name, avatar: other ? other.avatar : c.avatar, description: c.description,
    encrypted: !!c.encrypted, adminsOnly: !!c.admins_only, invite: me.admin ? c.invite : null, members, admin: !!me.admin,
    muted: !!me.muted, archived: !!me.archived, wallpaper: me.wallpaper, last,
    unread: get('SELECT COUNT(*) n FROM messages WHERE conv_id=? AND id>? AND sender<>? AND published=1 AND deleted=0', c.id, me.last_read, uid).n };
}
export function messageView(uid, m) {
  const file = m.file_id && get('SELECT id,name,mime,size FROM files WHERE id=?', m.file_id);
  const u = get('SELECT name,avatar FROM users WHERE id=?', m.sender);
  const reply = m.reply_to && get('SELECT m.body,m.encrypted,COALESCE(m.bot,u.name) name FROM messages m JOIN users u ON u.id=m.sender WHERE m.id=? AND m.deleted=0', m.reply_to);
  return { id: m.id, conv: m.conv_id, sender: m.sender, senderName: m.bot || (m.ai ? 'Cloud AI' : u.name), avatar: m.ai || m.bot ? null : u.avatar, body: m.body, file,
    reply: reply || null, replyTo: m.reply_to, forwarded: !!m.forwarded, encrypted: !!m.encrypted, ai: !!m.ai || !!m.bot, pinned: !!m.pinned,
    edited: !!m.edited, deleted: !!m.deleted, at: m.at, scheduled: m.published ? null : m.publish_at,
    reactions: all('SELECT emoji, COUNT(*) n, MAX(user_id=?) mine FROM reactions WHERE message_id=? GROUP BY emoji', uid, m.id),
    starred: !!get('SELECT 1 FROM stars WHERE user_id=? AND message_id=?', uid, m.id) };
}
const changed = (convId, extra = {}) => push(audience(convId), { t: 'msg', conv: convId, ...extra });

// Delivery side effects for a message that has just become visible.
export function announce(msg) {
  const c = get('SELECT * FROM convs WHERE id=?', msg.conv_id);
  const who = get('SELECT name,username FROM users WHERE id=?', msg.sender);
  const ids = audience(c.id);
  const mentions = msg.encrypted ? [] : (msg.body.match(/@[\w.]+/g) || []).map(s => s.slice(1).toLowerCase());
  const server = c.server_id && get('SELECT name FROM servers WHERE id=?', c.server_id);
  for (const id of ids) {
    if (online(id)) run('UPDATE members SET last_delivered=MAX(last_delivered,?) WHERE conv_id=? AND user_id=?', msg.id, c.id, id);
    if (id === msg.sender && !msg.ai) continue;
    if (get('SELECT muted FROM members WHERE conv_id=? AND user_id=?', c.id, id)?.muted) continue;
    const u = get('SELECT username, (SELECT r.name FROM server_members s JOIN roles r ON r.id=s.role_id WHERE s.user_id=users.id AND s.server_id=?) role FROM users WHERE id=?', c.server_id, id);
    const mentioned = mentions.includes(u.username) || mentions.includes('everyone') && c.type !== 'dm' || (u.role && mentions.includes(u.role.toLowerCase()));
    const where = server ? `${server.name} #${c.name}` : c.type === 'group' ? c.name : who.name;
    if (msg.ai) notify(id, 'ai', `Cloud AI replied in ${where}`, `conv:${c.id}`);
    else if (mentioned) notify(id, 'mention', `${who.name} mentioned you in ${where}`, `conv:${c.id}`);
    else if (c.kind === 'announcement') notify(id, 'announcement', `New announcement in ${where}`, `conv:${c.id}`);
    else if (c.type !== 'channel') notify(id, c.type === 'group' ? 'group' : 'message', `New message from ${where}`, `conv:${c.id}`);
  }
  changed(c.id, { id: msg.id, sender: msg.sender });
}
export function publishDue() {
  for (const m of all('SELECT * FROM messages WHERE published=0 AND publish_at<=?', now())) {
    // New id and time so it sorts and counts as unread from the moment it is released.
    const id = get('SELECT MAX(id)+1 n FROM messages').n;
    run('UPDATE messages SET id=?, published=1, at=? WHERE id=?', id, now(), m.id);
    announce(get('SELECT * FROM messages WHERE id=?', id));
  }
}

function friendship(a, b) { return get('SELECT status FROM contacts WHERE a=? AND b=?', a, b)?.status; }
function directConv(uid, otherId) {
  const key = [uid, otherId].sort((x, y) => x - y).join(':');
  let c = get('SELECT * FROM convs WHERE dm_key=?', key);
  if (!c) {
    const a = get('SELECT e2ee,pubkey FROM users WHERE id=?', uid), b = get('SELECT e2ee,pubkey FROM users WHERE id=?', otherId);
    const enc = (a.e2ee || b.e2ee) && a.pubkey && b.pubkey ? 1 : 0;
    const id = run("INSERT INTO convs(type,dm_key,encrypted) VALUES('dm',?,?)", key, enc).lastInsertRowid;
    for (const u of [uid, otherId]) run('INSERT INTO members(conv_id,user_id) VALUES(?,?)', id, u);
    c = get('SELECT * FROM convs WHERE id=?', id);
  }
  return c;
}
const addable = (uid, id) => friendship(uid, id) === 'accepted' && !blocked(uid, id) || fail(403, 'You can only add your contacts');
function ownImage(uid, id) { return id && get('SELECT id FROM files WHERE id=? AND owner=? AND public=1', id, uid)?.id || null; }

export default function chat(route) {
  // ---- files ----
  route('POST /api/upload', { raw: true }, ctx => new Promise((resolve, reject) => {
    limit('up:' + ctx.user.id, 60, 600e3);
    const mime = String(ctx.req.headers['content-type'] || 'application/octet-stream').slice(0, 100);
    const name = decodeURIComponent(String(ctx.req.headers['x-filename'] || 'file')).slice(0, 150);
    const isPublic = ctx.query.public === '1';
    if (isPublic && !/^image\/(png|jpeg|gif|webp)$/.test(mime)) fail(400, 'Choose a PNG, JPEG, GIF or WebP picture');
    const path = token(24), out = createWriteStream(join(UPLOAD_DIR, path));
    let size = 0, dead = false;
    const abort = e => { dead = true; out.destroy(); try { unlinkSync(join(UPLOAD_DIR, path)); } catch {} reject(e); };
    ctx.req.on('data', d => { if (dead) return; size += d.length; if (size > MAX_UPLOAD) { try { fail(413, 'Files can be up to 25 MB'); } catch (e) { abort(e); } } else out.write(d); });
    ctx.req.on('error', abort);
    ctx.req.on('end', () => { if (dead) return; out.end(() => {
      const id = run('INSERT INTO files(owner,name,mime,size,path,public,at) VALUES(?,?,?,?,?,?,?)', ctx.user.id, name, mime, size, path, isPublic ? 1 : 0, now()).lastInsertRowid;
      resolve({ id: Number(id), name, mime, size });
    }); });
  }));

  // ---- people ----
  route('GET /api/users/search', {}, ctx => {
    limit('search:' + ctx.user.id, 60, 60e3);
    const q = str(ctx.query.q, 'Search', 60, 3).toLowerCase(), uid = ctx.user.id;
    const phone = q.replace(/[\s()-]/g, '');
    const rows = /^\+\d{8,15}$/.test(phone) // phone lookups are exact match only
      ? all("SELECT * FROM users WHERE phone=? AND phone_verified=1 AND id<>? AND (phone_visibility='everyone' OR (phone_visibility='contacts' AND id IN (SELECT b FROM contacts WHERE a=? AND status='accepted')))", phone, uid, uid)
      : all('SELECT * FROM users WHERE username LIKE ? AND id<>? AND email_verified=1 LIMIT 20', q.replace(/^@/, '').replace(/[%_]/g, '') + '%', uid);
    return rows.filter(u => !blocked(uid, u.id)).map(u => ({ ...publicUser(uid, u), relation: friendship(uid, u.id) || null }));
  });
  route('GET /api/users/:id', {}, ctx => {
    const u = get('SELECT * FROM users WHERE id=?', ctx.params.id) || fail(404, 'No such user');
    return { ...publicUser(ctx.user.id, u), relation: friendship(ctx.user.id, u.id) || null };
  });
  route('GET /api/contacts', {}, ctx => ({
    contacts: all('SELECT b,status FROM contacts WHERE a=?', ctx.user.id).map(r => ({ ...user(ctx.user.id, r.b), relation: r.status })),
    blocked: all('SELECT b FROM blocks WHERE a=?', ctx.user.id).map(r => user(ctx.user.id, r.b)) }));
  route('POST /api/contacts/:id', {}, ctx => {
    const uid = ctx.user.id, other = +ctx.params.id;
    if (other === uid || !get('SELECT 1 FROM users WHERE id=?', other) || blocked(uid, other)) fail(400, 'Cannot add this user');
    limit('friend:' + uid, 40, 3600e3);
    const mine = friendship(uid, other);
    if (mine === 'incoming') {
      run("UPDATE contacts SET status='accepted' WHERE (a=? AND b=?) OR (a=? AND b=?)", uid, other, other, uid);
      notify(other, 'friend', `${ctx.user.name} accepted your friend request`, 'contacts');
    } else if (!mine) {
      run("INSERT INTO contacts VALUES(?,?,'outgoing'),(?,?,'incoming')", uid, other, other, uid);
      notify(other, 'friend', `${ctx.user.name} sent you a friend request`, 'contacts');
    }
    return { relation: friendship(uid, other) };
  });
  const unfriend = (a, b) => run('DELETE FROM contacts WHERE (a=? AND b=?) OR (a=? AND b=?)', a, b, b, a);
  route('DELETE /api/contacts/:id', {}, ctx => { unfriend(ctx.user.id, +ctx.params.id); push([+ctx.params.id], { t: 'refresh' }); return { ok: true }; });
  route('PUT /api/contacts/:id/name', {}, ctx => {
    const name = str(ctx.body.name, 'Name', 80, 0);
    if (name) run('INSERT OR REPLACE INTO nicknames VALUES(?,?,?)', ctx.user.id, +ctx.params.id, name);
    else run('DELETE FROM nicknames WHERE owner=? AND other=?', ctx.user.id, +ctx.params.id);
    return { ok: true };
  });
  route('POST /api/block/:id', {}, ctx => { unfriend(ctx.user.id, +ctx.params.id); run('INSERT OR IGNORE INTO blocks VALUES(?,?)', ctx.user.id, +ctx.params.id); return { ok: true }; });
  route('DELETE /api/block/:id', {}, ctx => { run('DELETE FROM blocks WHERE a=? AND b=?', ctx.user.id, +ctx.params.id); return { ok: true }; });
  route('POST /api/report/:id', {}, ctx => {
    limit('report:' + ctx.user.id, 10, 3600e3);
    run('INSERT INTO reports(reporter,target,reason,at) VALUES(?,?,?,?)', ctx.user.id, +ctx.params.id, str(ctx.body.reason, 'Reason', 500), now()); return { ok: true };
  });

  // ---- conversations ----
  route('GET /api/convs', {}, ctx => all("SELECT c.* FROM convs c JOIN members m ON m.conv_id=c.id WHERE m.user_id=?", ctx.user.id)
    .map(c => convView(ctx.user.id, c)).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0)));
  route('POST /api/dm/:id', {}, ctx => {
    const other = +ctx.params.id;
    if (friendship(ctx.user.id, other) !== 'accepted') fail(403, 'Add this person as a contact first');
    return { id: directConv(ctx.user.id, other).id };
  });
  route('POST /api/groups', {}, ctx => {
    const ids = [...new Set((ctx.body.members || []).map(Number))].slice(0, 100);
    ids.forEach(id => addable(ctx.user.id, id));
    const id = Number(run("INSERT INTO convs(type,name,description,avatar,invite) VALUES('group',?,?,?,?)", str(ctx.body.name, 'Group name', 60),
      str(ctx.body.description || '', 'Description', 300, 0), ownImage(ctx.user.id, ctx.body.avatar), token(9)).lastInsertRowid);
    run('INSERT INTO members(conv_id,user_id,admin) VALUES(?,?,1)', id, ctx.user.id);
    for (const u of ids) run('INSERT INTO members(conv_id,user_id) VALUES(?,?)', id, u);
    push([ctx.user.id, ...ids], { t: 'refresh' }); return { id };
  });
  const group = ctx => { const a = access(ctx.user.id, +ctx.params.id); if (a.conv.type !== 'group') fail(400, 'Not a group'); return a; };
  const admin = ctx => { const a = group(ctx); if (!a.manage) fail(403, 'Admins only'); return a; };
  route('PATCH /api/groups/:id', {}, ctx => {
    const { conv } = admin(ctx), b = ctx.body;
    run('UPDATE convs SET name=?,description=?,admins_only=?,avatar=? WHERE id=?', 'name' in b ? str(b.name, 'Name', 60) : conv.name,
      'description' in b ? str(b.description, 'Description', 300, 0) : conv.description, 'adminsOnly' in b ? +!!b.adminsOnly : conv.admins_only,
      ownImage(ctx.user.id, b.avatar) || conv.avatar, conv.id);
    changed(conv.id); return { ok: true };
  });
  route('POST /api/groups/:id/members/:uid', {}, ctx => {
    const { conv } = admin(ctx); addable(ctx.user.id, +ctx.params.uid);
    run('INSERT OR IGNORE INTO members(conv_id,user_id) VALUES(?,?)', conv.id, +ctx.params.uid); changed(conv.id); return { ok: true };
  });
  route('PATCH /api/groups/:id/members/:uid', {}, ctx => {
    const { conv } = admin(ctx);
    run('UPDATE members SET admin=? WHERE conv_id=? AND user_id=?', +!!ctx.body.admin, conv.id, +ctx.params.uid); changed(conv.id); return { ok: true };
  });
  route('DELETE /api/groups/:id/members/:uid', {}, ctx => {
    const target = +ctx.params.uid, a = target === ctx.user.id ? group(ctx) : admin(ctx), id = a.conv.id;
    run('DELETE FROM members WHERE conv_id=? AND user_id=?', id, target);
    if (!get('SELECT 1 FROM members WHERE conv_id=?', id)) run('DELETE FROM convs WHERE id=?', id);
    else if (!get('SELECT 1 FROM members WHERE conv_id=? AND admin=1', id)) run('UPDATE members SET admin=1 WHERE rowid=(SELECT MIN(rowid) FROM members WHERE conv_id=?)', id);
    push([target], { t: 'refresh' }); changed(id); return { ok: true };
  });
  route('POST /api/join/group/:code', {}, ctx => {
    const c = get("SELECT * FROM convs WHERE type='group' AND invite=?", ctx.params.code) || fail(404, 'Invite link is not valid');
    run('INSERT OR IGNORE INTO members(conv_id,user_id) VALUES(?,?)', c.id, ctx.user.id); changed(c.id); return { id: c.id };
  });
  route('PATCH /api/convs/:id/prefs', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id), b = ctx.body;
    run('INSERT OR IGNORE INTO members(conv_id,user_id) VALUES(?,?)', a.conv.id, ctx.user.id);
    if ('muted' in b) run('UPDATE members SET muted=? WHERE conv_id=? AND user_id=?', +!!b.muted, a.conv.id, ctx.user.id);
    if ('archived' in b) run('UPDATE members SET archived=? WHERE conv_id=? AND user_id=?', +!!b.archived, a.conv.id, ctx.user.id);
    if ('wallpaper' in b) run('UPDATE members SET wallpaper=? WHERE conv_id=? AND user_id=?', str(b.wallpaper, 'Wallpaper', 20, 0), a.conv.id, ctx.user.id);
    return { ok: true };
  });
  route('POST /api/convs/:id/encrypt', {}, ctx => { // one way on purpose: no silent downgrade
    const { conv } = access(ctx.user.id, +ctx.params.id);
    if (conv.type !== 'dm') fail(400, 'Encryption is available for one-to-one chats only');
    if (all('SELECT u.pubkey FROM members m JOIN users u ON u.id=m.user_id WHERE conv_id=?', conv.id).some(r => !r.pubkey))
      fail(409, 'The other person needs to turn on encryption in Settings first');
    run('UPDATE convs SET encrypted=1 WHERE id=?', conv.id); changed(conv.id); return { ok: true };
  });

  // ---- messages ----
  route('GET /api/convs/:id/messages', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id), uid = ctx.user.id;
    const before = +ctx.query.before || Number.MAX_SAFE_INTEGER;
    const rows = all('SELECT * FROM messages WHERE conv_id=? AND id<? AND (published=1 OR sender=?) ORDER BY id DESC LIMIT 60', a.conv.id, before, uid).reverse();
    return { messages: rows.map(m => messageView(uid, m)), more: rows.length === 60,
      pinned: all('SELECT * FROM messages WHERE conv_id=? AND pinned=1 AND deleted=0 AND published=1', a.conv.id).map(m => messageView(uid, m)),
      post: a.post, manage: a.manage,
      channel: a.conv.type === 'channel' ? { ticket: !!get('SELECT 1 FROM tickets WHERE conv_id=? AND closed=0', a.conv.id), id: a.conv.id, name: a.conv.name, kind: a.conv.kind, description: a.conv.description,
        readBy: a.conv.kind === 'announcement' && a.sa.can('announce') ? all('SELECT user_id, last_read FROM members WHERE conv_id=?', a.conv.id) : null,
        muted: !!get('SELECT muted FROM members WHERE conv_id=? AND user_id=?', a.conv.id, uid)?.muted } : null };
  });
  route('POST /api/convs/:id/messages', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id), b = ctx.body, c = a.conv;
    if (!a.post) fail(403, 'You cannot post here');
    limit('msg:' + ctx.user.id, 40, 10e3);
    const body = str(b.body || '', 'Message', c.encrypted ? 12000 : 4000, 0);
    if (c.encrypted && (!b.encrypted || b.fileId)) fail(400, 'This chat is encrypted: only encrypted text can be sent');
    if (!c.encrypted && b.encrypted) fail(400, 'This chat is not encrypted');
    const file = b.fileId ? get('SELECT id FROM files WHERE id=? AND owner=? AND public=0', b.fileId, ctx.user.id) || fail(400, 'Bad attachment') : null;
    if (!body && !file) fail(400, 'Message is empty');
    checkWords(ctx.user.id, c, body);
    const reply = b.replyTo ? get('SELECT id FROM messages WHERE id=? AND conv_id=?', b.replyTo, c.id)?.id : null;
    let at = now(), publishAt = null;
    if (b.publishAt) {
      if (c.kind !== 'announcement' || b.publishAt <= at) fail(400, 'Only announcements can be scheduled, for a future time');
      publishAt = +b.publishAt;
    }
    const id = Number(run('INSERT INTO messages(conv_id,sender,body,file_id,reply_to,encrypted,publish_at,published,at) VALUES(?,?,?,?,?,?,?,?,?)',
      c.id, ctx.user.id, body, file?.id ?? null, reply ?? null, c.encrypted, publishAt, publishAt ? 0 : 1, at).lastInsertRowid);
    if (!publishAt) {
      announce(get('SELECT * FROM messages WHERE id=?', id));
      if (!c.encrypted && c.type === 'channel' && (c.kind === 'ai' || /(^|\s)@ai\b/i.test(body))) askAI(ctx.user, c, body);
    }
    return { id };
  });
  const own = ctx => {
    const m = get('SELECT * FROM messages WHERE id=? AND deleted=0', ctx.params.id) || fail(404, 'Message not found');
    const a = access(ctx.user.id, m.conv_id);
    if (!m.published && m.sender !== ctx.user.id) fail(404, 'Message not found');
    return { m, a };
  };
  route('PATCH /api/messages/:id', {}, ctx => {
    const { m, a } = own(ctx);
    if (m.sender !== ctx.user.id || m.ai || m.bot || !a.post) fail(403, 'You cannot edit this message');
    checkWords(ctx.user.id, a.conv, String(ctx.body.body || ''));
    run('UPDATE messages SET body=?, edited=? WHERE id=?', str(ctx.body.body, 'Message', m.encrypted ? 12000 : 4000), now(), m.id); changed(m.conv_id); return { ok: true };
  });
  route('DELETE /api/messages/:id', {}, ctx => {
    const { m, a } = own(ctx);
    if (m.sender !== ctx.user.id && !(a.conv.type !== 'dm' && a.manage)) fail(403, 'You cannot delete this message');
    run("UPDATE messages SET deleted=1, body='', file_id=NULL, pinned=0, published=1 WHERE id=?", m.id);
    run('DELETE FROM donations WHERE message_id=?', m.id); changed(m.conv_id); return { ok: true };
  });
  route('POST /api/messages/:id/react', {}, ctx => {
    const { m, a } = own(ctx), emoji = str(ctx.body.emoji, 'Emoji', 8);
    if (!a.post) fail(403, 'You cannot react here');
    if (!run('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?', m.id, ctx.user.id, emoji).changes) run('INSERT INTO reactions VALUES(?,?,?)', m.id, ctx.user.id, emoji);
    changed(m.conv_id); return { ok: true };
  });
  route('POST /api/messages/:id/pin', {}, ctx => {
    const { m, a } = own(ctx);
    if (a.conv.type !== 'dm' && !a.manage) fail(403, 'Admins only');
    run('UPDATE messages SET pinned=1-pinned WHERE id=?', m.id); changed(m.conv_id); return { ok: true };
  });
  route('POST /api/messages/:id/star', {}, ctx => {
    const { m } = own(ctx);
    if (!run('DELETE FROM stars WHERE user_id=? AND message_id=?', ctx.user.id, m.id).changes) run('INSERT INTO stars VALUES(?,?)', ctx.user.id, m.id);
    return { ok: true };
  });
  route('POST /api/messages/:id/forward', {}, ctx => {
    const { m } = own(ctx), target = access(ctx.user.id, +ctx.body.conv);
    if (m.encrypted || target.conv.encrypted) fail(400, 'Messages cannot be forwarded to or from encrypted chats');
    if (!target.post) fail(403, 'You cannot post there');
    checkWords(ctx.user.id, target.conv, m.body);
    limit('msg:' + ctx.user.id, 40, 10e3);
    const id = run('INSERT INTO messages(conv_id,sender,body,file_id,forwarded,at) VALUES(?,?,?,?,1,?)', target.conv.id, ctx.user.id, m.body, m.file_id, now()).lastInsertRowid;
    announce(get('SELECT * FROM messages WHERE id=?', id)); return { ok: true };
  });
  route('POST /api/messages/:id/donate', {}, ctx => {
    const { m } = own(ctx);
    if (!ctx.user.ai_personalize) fail(403, 'Turn on AI Personalization first');
    if (m.sender !== ctx.user.id || m.encrypted || m.ai || m.bot || !m.body) fail(400, 'Only your own unencrypted text can be shared');
    run('INSERT OR REPLACE INTO donations VALUES(?,?,?,?)', ctx.user.id, m.id, m.body, now()); return { ok: true };
  });
  route('POST /api/convs/:id/read', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id);
    run('INSERT OR IGNORE INTO members(conv_id,user_id) VALUES(?,?)', a.conv.id, ctx.user.id);
    const last = get('SELECT MAX(id) n FROM messages WHERE conv_id=? AND published=1', a.conv.id).n || 0;
    const r = run('UPDATE members SET last_read=?, last_delivered=? WHERE conv_id=? AND user_id=? AND last_read<?', last, last, a.conv.id, ctx.user.id, last);
    run('UPDATE notifications SET seen=1 WHERE user_id=? AND link=?', ctx.user.id, `conv:${a.conv.id}`);
    if (r.changes && a.conv.type !== 'channel') push(audience(a.conv.id), { t: 'receipt', conv: a.conv.id });
    return { ok: true };
  });

  // ---- search, notifications, calls ----
  route('GET /api/search', {}, ctx => {
    const q = str(ctx.query.q, 'Search', 80, 2), uid = ctx.user.id, like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const readable = id => { try { access(uid, id); return true; } catch { return false; } };
    const msgs = all(`SELECT m.* FROM messages m LEFT JOIN files f ON f.id=m.file_id WHERE m.deleted=0 AND m.encrypted=0 AND m.published=1
      AND (m.body LIKE ? ESCAPE '\\' OR f.name LIKE ? ESCAPE '\\') AND (m.conv_id IN (SELECT conv_id FROM members WHERE user_id=?)
      OR m.conv_id IN (SELECT c.id FROM convs c JOIN server_members s ON s.server_id=c.server_id WHERE s.user_id=?)) ORDER BY m.id DESC LIMIT 100`, like, like, uid, uid)
      .filter(m => readable(m.conv_id)).slice(0, 40).map(m => messageView(uid, m));
    return { messages: msgs,
      servers: all("SELECT s.id,s.name FROM servers s JOIN server_members m ON m.server_id=s.id WHERE m.user_id=? AND s.name LIKE ? ESCAPE '\\'", uid, like),
      channels: all("SELECT c.id,c.name,c.server_id FROM convs c JOIN server_members m ON m.server_id=c.server_id WHERE m.user_id=? AND c.name LIKE ? ESCAPE '\\' LIMIT 40", uid, like).filter(c => readable(c.id)) };
  });
  route('GET /api/starred', {}, ctx => all('SELECT m.* FROM messages m JOIN stars s ON s.message_id=m.id WHERE s.user_id=? AND m.deleted=0 ORDER BY m.id DESC', ctx.user.id)
    .filter(m => { try { access(ctx.user.id, m.conv_id); return true; } catch { return false; } }).map(m => messageView(ctx.user.id, m)));
  route('GET /api/notifications', {}, ctx => all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 60', ctx.user.id));
  route('POST /api/notifications/seen', {}, ctx => { run('UPDATE notifications SET seen=1 WHERE user_id=?', ctx.user.id); return { ok: true }; });
  route('GET /api/calls', {}, ctx => all(`SELECT c.*, p.joined, u.name starterName, v.name convName FROM calls c JOIN convs v ON v.id=c.conv_id JOIN users u ON u.id=c.starter
      JOIN call_parts p ON p.call_id=c.id AND p.user_id=? WHERE v.type<>'channel' ORDER BY c.id DESC LIMIT 60`, ctx.user.id));
}
