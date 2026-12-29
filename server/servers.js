import { get, all, run } from './db.js';
import { token, fail, str, limit, push, notify, access, serverAccess, PERMS, sockets } from './core.js';
import { publicUser } from './chat.js';
import { welcome, installed } from './apps.js';

export const KINDS = ['general', 'text', 'voice', 'video', 'announcement', 'rules', 'events', 'media', 'documents', 'ai', 'discussion'];
const members = sid => all('SELECT user_id id FROM server_members WHERE server_id=?', sid).map(r => r.id);
const refresh = sid => push(members(sid), { t: 'server', id: sid });
const slug = v => str(v, 'Channel name', 40).toLowerCase().replace(/\s+/g, '-');

function join(uid, sid) {
  if (get('SELECT 1 FROM bans WHERE server_id=? AND user_id=?', sid, uid)) fail(403, 'You are banned from this server');
  const role = get("SELECT id FROM roles WHERE server_id=? AND name='Member'", sid);
  const added = run('INSERT OR IGNORE INTO server_members VALUES(?,?,?)', sid, uid, role?.id ?? null).changes;
  refresh(sid);
  if (added) welcome(uid, sid);
}
function icon(uid, id) { return id && get('SELECT id FROM files WHERE id=? AND owner=? AND public=1', id, uid)?.id || null; }

export default function servers(route) {
  route('GET /api/servers', {}, ctx => all('SELECT s.id,s.name,s.icon FROM servers s JOIN server_members m ON m.server_id=s.id WHERE m.user_id=?', ctx.user.id));
  route('GET /api/discover', {}, ctx => all('SELECT id,name,icon,description,(SELECT COUNT(*) FROM server_members WHERE server_id=servers.id) members FROM servers WHERE public=1 AND id NOT IN (SELECT server_id FROM server_members WHERE user_id=?) LIMIT 50', ctx.user.id));
  route('POST /api/servers', {}, ctx => {
    limit('mkserver:' + ctx.user.id, 10, 3600e3);
    const id = Number(run('INSERT INTO servers(name,description,public,icon,owner,invite) VALUES(?,?,?,?,?,?)', str(ctx.body.name, 'Server name', 60),
      str(ctx.body.description || '', 'Description', 300, 0), +!!ctx.body.public, icon(ctx.user.id, ctx.body.icon), ctx.user.id, token(9)).lastInsertRowid);
    for (const [name, perms, rank] of [['Administrator', PERMS, 30], ['Moderator', ['send', 'manage_members', 'manage_voice', 'announce'], 20], ['Member', ['send'], 10]])
      run('INSERT INTO roles(server_id,name,perms,rank) VALUES(?,?,?,?)', id, name, JSON.stringify(perms), rank);
    [['general', 'general', 'Text'], ['announcements', 'announcement', 'Info'], ['rules', 'rules', 'Info'], ['ask-ai', 'ai', 'Text'], ['lounge', 'voice', 'Voice']]
      .forEach(([name, kind, cat], i) => run("INSERT INTO convs(type,server_id,name,kind,category,position) VALUES('channel',?,?,?,?,?)", id, name, kind, cat, i));
    run('INSERT INTO server_members VALUES(?,?,NULL)', id, ctx.user.id);
    return { id };
  });
  route('POST /api/join/server/:code', {}, ctx => {
    const s = get('SELECT id FROM servers WHERE invite=?', ctx.params.code) || fail(404, 'Invite link is not valid');
    join(ctx.user.id, s.id); return { id: s.id };
  });
  route('POST /api/servers/:id/join', {}, ctx => {
    const s = get('SELECT id FROM servers WHERE id=? AND public=1', ctx.params.id) || fail(404, 'Server not found');
    join(ctx.user.id, s.id); return { id: s.id };
  });
  route('GET /api/servers/:id', {}, ctx => {
    const sid = +ctx.params.id, uid = ctx.user.id, sa = serverAccess(uid, sid);
    const channels = all('SELECT * FROM convs WHERE server_id=? ORDER BY position,id', sid).filter(c => { try { access(uid, c.id); return true; } catch { return false; } })
      .map(c => ({ id: c.id, name: c.name, kind: c.kind, category: c.category, description: c.description, privateRoles: c.private_roles ? JSON.parse(c.private_roles) : null,
        unread: get('SELECT COUNT(*) n FROM messages WHERE conv_id=? AND published=1 AND deleted=0 AND sender<>? AND id>COALESCE((SELECT last_read FROM members WHERE conv_id=? AND user_id=?),0)', c.id, uid, c.id, uid).n }));
    return { id: sid, name: sa.server.name, icon: sa.server.icon, description: sa.server.description, public: !!sa.server.public, owner: sa.server.owner,
      invite: sa.server.invite, perms: sa.perms, isOwner: sa.owner, channels, apps: installed(sid),
      roles: all('SELECT * FROM roles WHERE server_id=? ORDER BY rank DESC', sid).map(r => ({ ...r, perms: JSON.parse(r.perms) })),
      members: all('SELECT user_id,role_id FROM server_members WHERE server_id=?', sid).map(m => ({ ...publicUser(uid, get('SELECT * FROM users WHERE id=?', m.user_id)), roleId: m.role_id })),
      bans: sa.can('manage_members') ? all('SELECT u.id,u.username FROM bans b JOIN users u ON u.id=b.user_id WHERE server_id=?', sid) : [] };
  });
  const need = (ctx, perm) => { const sa = serverAccess(ctx.user.id, +ctx.params.id); if (perm && !sa.can(perm)) fail(403, 'You do not have permission'); return sa; };
  route('PATCH /api/servers/:id', {}, ctx => {
    const { server: s } = need(ctx, 'manage_server'), b = ctx.body;
    run('UPDATE servers SET name=?,description=?,public=?,icon=? WHERE id=?', 'name' in b ? str(b.name, 'Name', 60) : s.name,
      'description' in b ? str(b.description, 'Description', 300, 0) : s.description, 'public' in b ? +!!b.public : s.public, icon(ctx.user.id, b.icon) || s.icon, s.id);
    refresh(s.id); return { ok: true };
  });
  route('POST /api/servers/:id/invite', {}, ctx => { need(ctx, 'manage_server'); run('UPDATE servers SET invite=? WHERE id=?', token(9), +ctx.params.id); refresh(+ctx.params.id); return { ok: true }; });
  route('POST /api/servers/:id/invite/:uid', {}, ctx => {
    const sa = need(ctx), other = +ctx.params.uid;
    if (!get("SELECT 1 FROM contacts WHERE a=? AND b=? AND status='accepted'", ctx.user.id, other)) fail(403, 'You can only invite your contacts');
    limit('invite:' + ctx.user.id, 30, 3600e3);
    notify(other, 'invite', `${ctx.user.name} invited you to ${sa.server.name}`, `invite:${sa.server.invite}`); return { ok: true };
  });
  route('DELETE /api/servers/:id', {}, ctx => {
    const sa = need(ctx); if (!sa.owner) fail(403, 'Only the owner can delete a server');
    const ids = members(sa.server.id); run('DELETE FROM servers WHERE id=?', sa.server.id); push(ids, { t: 'refresh' }); return { ok: true };
  });
  route('POST /api/servers/:id/leave', {}, ctx => {
    const sa = need(ctx); if (sa.owner) fail(400, 'The owner cannot leave. Delete the server instead.');
    run('DELETE FROM server_members WHERE server_id=? AND user_id=?', sa.server.id, ctx.user.id); refresh(sa.server.id); return { ok: true };
  });

  // ---- members and roles ----
  const outrank = (ctx, sa) => {
    const target = +ctx.params.uid, t = serverAccess(target, sa.server.id);
    if (target !== ctx.user.id && sa.rank <= t.rank) fail(403, 'That member has an equal or higher role');
    return target;
  };
  route('DELETE /api/servers/:id/members/:uid', {}, ctx => {
    const sa = need(ctx, 'manage_members'), target = outrank(ctx, sa);
    if (target === ctx.user.id) fail(400, 'Use Leave server instead');
    run('DELETE FROM server_members WHERE server_id=? AND user_id=?', sa.server.id, target);
    if (ctx.query.ban) run('INSERT OR IGNORE INTO bans VALUES(?,?)', sa.server.id, target);
    push([target], { t: 'refresh' }); refresh(sa.server.id); return { ok: true };
  });
  route('DELETE /api/servers/:id/bans/:uid', {}, ctx => { need(ctx, 'manage_members'); run('DELETE FROM bans WHERE server_id=? AND user_id=?', +ctx.params.id, +ctx.params.uid); return { ok: true }; });
  const grantable = (sa, perms) => perms.every(p => sa.can(p)) || fail(403, 'You cannot grant permissions you do not have');
  route('PATCH /api/servers/:id/members/:uid', {}, ctx => {
    const sa = need(ctx, 'manage_server'), target = outrank(ctx, sa);
    const role = get('SELECT * FROM roles WHERE id=? AND server_id=?', ctx.body.roleId, sa.server.id) || fail(400, 'No such role');
    if (role.rank >= sa.rank) fail(403, 'That role is not below yours');
    grantable(sa, JSON.parse(role.perms));
    run('UPDATE server_members SET role_id=? WHERE server_id=? AND user_id=?', role.id, sa.server.id, target); refresh(sa.server.id); return { ok: true };
  });
  route('POST /api/servers/:id/roles', {}, ctx => {
    const sa = need(ctx, 'manage_server'), perms = (ctx.body.perms || []).filter(p => PERMS.includes(p));
    grantable(sa, perms);
    run('INSERT INTO roles(server_id,name,perms,rank) VALUES(?,?,?,?)', sa.server.id, str(ctx.body.name, 'Role name', 30), JSON.stringify(perms), Math.min(15, sa.rank - 1));
    refresh(sa.server.id); return { ok: true };
  });

  // ---- channels ----
  const fields = (ctx, sid, cur = {}) => {
    const b = ctx.body;
    const kind = b.kind ?? cur.kind ?? 'text'; if (!KINDS.includes(kind)) fail(400, 'Unknown channel type');
    let priv = cur.private_roles ?? null;
    if ('privateRoles' in b) priv = Array.isArray(b.privateRoles) ? JSON.stringify(b.privateRoles.map(Number).filter(r => get('SELECT 1 FROM roles WHERE id=? AND server_id=?', r, sid))) : null;
    return [slug(b.name ?? cur.name), kind, str(b.category ?? cur.category ?? '', 'Category', 30, 0), str(b.description ?? cur.description ?? '', 'Description', 300, 0), priv];
  };
  route('POST /api/servers/:id/channels', {}, ctx => {
    const sa = serverAccess(ctx.user.id, +ctx.params.id), voice = ['voice', 'video'].includes(ctx.body.kind);
    if (!sa.can('manage_channels') && !(voice && sa.can('manage_voice'))) fail(403, 'You do not have permission');
    const pos = get('SELECT COALESCE(MAX(position),0)+1 n FROM convs WHERE server_id=?', sa.server.id).n;
    const id = run("INSERT INTO convs(type,server_id,name,kind,category,description,private_roles,position) VALUES('channel',?,?,?,?,?,?,?)", sa.server.id, ...fields(ctx, sa.server.id), pos).lastInsertRowid;
    refresh(sa.server.id); return { id: Number(id) };
  });
  route('PATCH /api/channels/:id', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id); if (a.conv.type !== 'channel' || !a.manage) fail(403, 'You do not have permission');
    run('UPDATE convs SET name=?,kind=?,category=?,description=?,private_roles=? WHERE id=?', ...fields(ctx, a.conv.server_id, a.conv), a.conv.id);
    refresh(a.conv.server_id); return { ok: true };
  });
  route('DELETE /api/channels/:id', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id); if (a.conv.type !== 'channel' || !a.manage) fail(403, 'You do not have permission');
    run('DELETE FROM convs WHERE id=?', a.conv.id); refresh(a.conv.server_id); return { ok: true };
  });
  route('PUT /api/servers/:id/order', {}, ctx => {
    need(ctx, 'manage_channels');
    (ctx.body.order || []).forEach((o, i) => run('UPDATE convs SET position=?, category=? WHERE id=? AND server_id=?', i, str(o.category || '', 'Category', 30, 0), +o.id, +ctx.params.id));
    refresh(+ctx.params.id); return { ok: true };
  });
}
