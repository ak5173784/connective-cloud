// Built-in server apps ("bots"). They run inside this app; Discord bots cannot be installed here.
import { get, all, run } from './db.js';
import { fail, str, limit, push, audience, access, serverAccess, now } from './core.js';

export const APPS = ['tickets', 'welcome', 'filter'];
const row = (sid, app) => get('SELECT config FROM server_apps WHERE server_id=? AND app=?', sid, app);
export const installed = sid => all('SELECT app FROM server_apps WHERE server_id=?', sid).map(r => r.app);
const refresh = sid => push(all('SELECT user_id id FROM server_members WHERE server_id=?', sid).map(r => r.id), { t: 'server', id: sid });

function botSay(conv, bot, body) {
  const owner = get('SELECT owner FROM servers WHERE id=?', conv.server_id).owner;
  run('INSERT INTO messages(conv_id,sender,body,bot,at) VALUES(?,?,?,?,?)', conv.id, owner, body.slice(0, 4000), bot, now());
  push(audience(conv.id), { t: 'msg', conv: conv.id });
}

// Called once when someone newly joins a server.
export function welcome(uid, sid) {
  const app = row(sid, 'welcome'); if (!app) return;
  const cfg = JSON.parse(app.config);
  const conv = get("SELECT * FROM convs WHERE id=? AND server_id=? AND type='channel'", cfg.channel, sid);
  if (conv) botSay(conv, 'Welcome Bot', cfg.message.replaceAll('{user}', get('SELECT name FROM users WHERE id=?', uid).name));
}

// Blocks listed words in server channels. People who manage the server are exempt.
export function checkWords(uid, conv, body) {
  if (conv.type !== 'channel') return;
  const app = row(conv.server_id, 'filter'); if (!app || serverAccess(uid, conv.server_id).can('manage_server')) return;
  const hit = JSON.parse(app.config).words.some(w => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(body));
  if (hit) fail(400, 'AutoMod blocked this message: it contains a word this server does not allow');
}

export default function apps(route) {
  const manager = ctx => { const sa = serverAccess(ctx.user.id, +ctx.params.id); if (!sa.can('manage_server')) fail(403, 'You do not have permission'); return sa.server.id; };
  route('GET /api/servers/:id/apps', {}, ctx => Object.fromEntries(all('SELECT app,config FROM server_apps WHERE server_id=?', manager(ctx)).map(r => [r.app, JSON.parse(r.config)])));
  route('PUT /api/servers/:id/apps/:app', {}, ctx => {
    const sid = manager(ctx), app = ctx.params.app, b = ctx.body;
    if (!APPS.includes(app)) fail(404, 'No such app');
    let cfg = {};
    if (app === 'welcome') {
      const conv = get("SELECT id FROM convs WHERE id=? AND server_id=? AND type='channel' AND private_roles IS NULL", +b.channel, sid) || fail(400, 'Choose a public channel');
      cfg = { channel: conv.id, message: str(b.message, 'Welcome message', 500) };
    }
    if (app === 'filter') {
      const words = [...new Set(str(b.words, 'Blocked words', 2000).split(',').map(w => w.trim().toLowerCase()).filter(Boolean))].slice(0, 100);
      if (!words.length) fail(400, 'Add at least one word');
      cfg = { words };
    }
    run('INSERT OR REPLACE INTO server_apps VALUES(?,?,?)', sid, app, JSON.stringify(cfg));
    refresh(sid); return { ok: true };
  });
  route('DELETE /api/servers/:id/apps/:app', {}, ctx => {
    const sid = manager(ctx); run('DELETE FROM server_apps WHERE server_id=? AND app=?', sid, ctx.params.app); refresh(sid); return { ok: true };
  });

  // ---- tickets: a private channel for one member and the channel managers ----
  route('POST /api/servers/:id/tickets', {}, ctx => {
    const sa = serverAccess(ctx.user.id, +ctx.params.id), sid = sa.server.id, uid = ctx.user.id;
    if (!row(sid, 'tickets')) fail(404, 'Tickets are not turned on for this server');
    const open = get('SELECT t.conv_id id FROM tickets t JOIN convs c ON c.id=t.conv_id WHERE c.server_id=? AND t.user_id=? AND t.closed=0', sid, uid);
    if (open) return { id: open.id };
    limit('ticket:' + uid, 5, 3600e3);
    const topic = str(ctx.body.topic, 'Topic', 300);
    const pos = get('SELECT COALESCE(MAX(position),0)+1 n FROM convs WHERE server_id=?', sid).n;
    const id = Number(run("INSERT INTO convs(type,server_id,name,kind,category,description,private_roles,position) VALUES('channel',?,?,'text','Tickets',?,'[]',?)",
      sid, `ticket-${ctx.user.username}`, topic, pos).lastInsertRowid);
    run('INSERT INTO tickets(conv_id,user_id) VALUES(?,?)', id, uid);
    botSay(get('SELECT * FROM convs WHERE id=?', id), 'Ticket Bot', `Ticket opened by ${ctx.user.name}: ${topic}\nThe server staff will reply here. Use "Close ticket" when it is solved.`);
    refresh(sid); return { id };
  });
  route('POST /api/channels/:id/close', {}, ctx => {
    const a = access(ctx.user.id, +ctx.params.id), t = get('SELECT * FROM tickets WHERE conv_id=? AND closed=0', a.conv.id);
    if (!t) fail(404, 'No open ticket here');
    if (t.user_id !== ctx.user.id && !a.manage) fail(403, 'You do not have permission');
    botSay(a.conv, 'Ticket Bot', `Ticket closed by ${ctx.user.name}.`);
    run('UPDATE tickets SET closed=1 WHERE conv_id=?', a.conv.id);
    run('UPDATE convs SET name=? WHERE id=?', a.conv.name.replace(/^ticket-/, 'closed-'), a.conv.id);
    refresh(a.conv.server_id); push([t.user_id], { t: 'refresh' }); return { ok: true };
  });
}
