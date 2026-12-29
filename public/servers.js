import { S, h, api, post, patch, del, act, btn, toast, modal, form, field, select, check, avatar, empty, upload } from './lib.js';
import { chatPane } from './chat.js';
import { go, refresh, page, userCard } from './app.js';

const KINDS = ['general', 'text', 'voice', 'video', 'announcement', 'rules', 'events', 'media', 'documents', 'ai', 'discussion'];
const ICON = { voice: '🔊', video: '🎥', announcement: '📣', rules: '📜', events: '📅', media: '🖼', documents: '📄', ai: '✨', discussion: '🗣' };

export async function serversHome() {
  const found = await api('discover');
  return page('Servers', h('div.row.wrap', null, S.servers.map(s => btn(s.name, () => go('server', s.id), 'chip'))),
    h('h3', null, 'Create a server'), form(async (v, el) => {
      const pic = el.querySelector('[name=pic]').files[0];
      const r = await post('servers', { name: v.name, description: v.description, public: !!v.public, icon: pic ? (await upload(pic, true)).id : null });
      await refresh(); await go('server', r.id);
    }, field('Name', 'name', 'text', { required: true }), field('Description', 'description'), field('Icon', 'pic', 'file', { accept: 'image/*' }), check('Public: anyone can find and join', 'public', false), h('button.primary', null, 'Create server')),
    h('h3', null, 'Join with an invite code'), form(async v => { const r = await post('join/server/' + encodeURIComponent(v.code.split('join-server-').pop().trim())); await refresh(); await go('server', r.id); }, h('div.row', null, h('input', { name: 'code', placeholder: 'Invite link or code', required: true }), h('button', null, 'Join'))),
    h('h3', null, 'Discover'), found.length ? found.map(s => h('div.row.line', null, avatar(s.name, s.icon), h('span.grow', null, h('b', null, s.name), h('small', null, `${s.members} members · ${s.description}`)),
      btn('Join', act(async () => { await post(`servers/${s.id}/join`); await refresh(); await go('server', s.id); })))) : empty('No public servers to join yet'));
}

export async function serverView(id) {
  const s = await api('servers/' + id);
  for (const m of s.members) (S.names ||= {})[m.id] = m.name;
  const can = p => s.perms.includes(p);
  const open = s.channels.find(c => c.id === S.channel);
  S.open = open?.id || null;
  let dragged = null;
  const drop = async target => {
    if (!dragged || dragged.id === target.id) return;
    const order = s.channels.filter(c => c.id !== dragged.id);
    order.splice(order.findIndex(c => c.id === target.id), 0, { ...dragged, category: target.category });
    await api(`servers/${id}/order`, { method: 'PUT', body: { order: order.map(c => ({ id: c.id, category: c.category })) } });
    await go('server', id);
  };
  const categories = [...new Set(s.channels.map(c => c.category))];
  const list = h('aside.list', null, h('header', null, btn('‹', () => go('servers'), 'ghost'), h('h2', null, s.name),
      (can('manage_channels') || can('manage_voice')) && h('button.ghost', { type: 'button', title: 'Create channel', onclick: () => channelForm(s) }, '+')),
    s.apps.includes('tickets') && btn('🎫 Open a ticket', () => ticketForm(s), 'primary wide'),
    h('div.items', null, categories.map(cat => [h('h4', null, cat || 'Channels'), s.channels.filter(c => c.category === cat).map(c => h('div.row', { draggable: can('manage_channels'),
      ondragstart: () => dragged = c, ondragover: e => e.preventDefault(), ondrop: act(() => drop(c)) },
      h('button.item.slim', { class: c.id === S.open ? 'active' : '', onclick: () => { S.channel = c.id; go('server', id); } }, `${ICON[c.kind] || '#'} ${c.name}${c.privateRoles ? ' 🔒' : ''}`, c.unread > 0 && h('em.badge', null, c.unread)),
      can('manage_channels') && btn('✎', () => channelForm(s, c), 'ghost')))]),
    (can('manage_channels') || can('manage_voice')) && btn('+ Create channel', () => channelForm(s), 'ghost')),
    h('footer.server-foot', null, btn('⚙️ Server settings & apps', () => manage(s), 'wide')));
  return [list, open ? await chatPane(open.id) : h('section.pane.blank', null, empty('Choose a channel'))];
}
function channelForm(s, c) {
  const roles = s.roles;
  const close = modal(c ? 'Edit channel' : 'New channel', form(async (v, el) => {
    const picked = [...el.querySelectorAll('[data-role]:checked')].map(i => +i.dataset.role);
    const body = { name: v.name, kind: v.kind, category: v.category, description: v.description, privateRoles: v.private ? picked : null };
    if (c) await patch('channels/' + c.id, body); else await post(`servers/${s.id}/channels`, body);
    close(); await go('server', s.id);
  }, field('Name', 'name', 'text', { required: true, value: c?.name || '' }), select('Type', 'kind', KINDS, c?.kind || 'text'), field('Category', 'category', 'text', { value: c?.category || '' }),
    field('Description', 'description', 'text', { value: c?.description || '' }), check('Private channel (only the roles below, and channel managers)', 'private', !!c?.privateRoles),
    roles.map(r => check(r.name, 'role', c?.privateRoles?.includes(r.id), { 'data-role': r.id })), h('button.primary', null, 'Save')),
    c && btn('Delete channel', act(async () => { if (!confirm('Delete this channel and its messages?')) return; await del('channels/' + c.id); close(); S.channel = null; await go('server', s.id); }), 'danger'));
}
function ticketForm(s) {
  const close = modal('Open a ticket', h('p.muted', null, 'This creates a private channel for you and the server staff.'),
    form(async v => { const r = await post(`servers/${s.id}/tickets`, v); close(); S.channel = r.id; await refresh(); await go('server', s.id); },
      field('What do you need help with?', 'topic', 'textarea', { required: true }), h('button.primary', null, 'Create ticket')));
}
async function appsSection(s, again) {
  const on = await api(`servers/${s.id}/apps`);
  const open = s.channels.filter(c => !c.privateRoles);
  const save = (app, body) => async () => { await api(`servers/${s.id}/apps/${app}`, { method: 'PUT', body }); await again(); };
  const card = (app, title, text, ...fields) => h('div.panel', null, h('h3', null, title), h('p.muted', null, text),
    form(async v => { await save(app, v)(); toast(title + ' saved'); }, ...fields, h('div.row.wrap', null,
      h('button.primary', null, on[app] ? 'Save' : 'Add to server'),
      on[app] && btn('Remove', act(async () => { await del(`servers/${s.id}/apps/${app}`); await again(); }, title + ' removed'), 'danger'))));
  return [h('h3', null, 'Apps & bots'),
    card('tickets', '🎫 Ticket Bot', 'Members open a private help channel that only they and channel managers can see.'),
    card('welcome', '👋 Welcome Bot', 'Posts a message when someone joins. {user} becomes their name.',
      select('Channel', 'channel', open.map(c => [c.id, c.name]), on.welcome?.channel),
      field('Message', 'message', 'text', { required: true, value: on.welcome?.message || 'Welcome, {user}! 👋' })),
    card('filter', '🛡️ AutoMod', 'Blocks messages with words you list. Server managers are exempt.',
      field('Blocked words, separated by commas', 'words', 'text', { required: true, value: on.filter?.words.join(', ') || '' }))];
}
async function manage(s) {
  const can = p => s.perms.includes(p);
  const { contacts } = await api('contacts');
  const link = `${location.origin}/#join-server-${s.invite}`;
  const again = async () => { close(); await refresh(); await go('server', s.id); };
  const run = fn => act(async () => { await fn(); await again(); });
  const reopen = async () => { await again(); await manage(await api('servers/' + s.id)); };
  const appCards = can('manage_server') ? await appsSection(s, reopen) : null;
  const close = modal(s.name, h('p', null, s.description), appCards,
    h('p', null, 'Invite link: ', h('code', null, link)),
    can('manage_server') && btn('Reset invite link', run(() => post(`servers/${s.id}/invite`)), 'chip'),
    h('div.row.wrap', null, contacts.filter(c => c.relation === 'accepted' && !s.members.some(m => m.id === c.id)).map(c => btn('Invite ' + c.name, act(() => post(`servers/${s.id}/invite/${c.id}`), 'Invitation sent'), 'chip'))),
    can('manage_server') && [h('h3', null, 'Settings'), form(async (v, el) => {
      const pic = el.querySelector('[name=pic]').files[0];
      await patch('servers/' + s.id, { name: v.name, description: v.description, public: !!v.public, icon: pic ? (await upload(pic, true)).id : null }); await again();
    }, field('Name', 'name', 'text', { value: s.name }), field('Description', 'description', 'text', { value: s.description }), field('New icon', 'pic', 'file', { accept: 'image/*' }), check('Public', 'public', s.public), h('button.primary', null, 'Save')),
      h('h3', null, 'New custom role'), form(async (v, el) => { await post(`servers/${s.id}/roles`, { name: v.name, perms: [...el.querySelectorAll('[data-perm]:checked')].map(i => i.dataset.perm) }); await again(); },
        field('Role name', 'name', 'text', { required: true }), ['send', 'manage_channels', 'manage_members', 'announce', 'manage_server', 'manage_voice'].map(p => check(p.replace('_', ' '), p, p === 'send', { 'data-perm': p })), h('button', null, 'Create role'))],
    h('h3', null, `Members (${s.members.length})`),
    s.members.map(m => h('div.row.wrap.line', null, btn(m.name + (m.online ? ' ●' : ''), () => userCard(m.id), 'ghost grow'),
      m.id === s.owner ? h('em', null, 'Owner') : can('manage_server') ? h('select', { onchange: run(() => patch(`servers/${s.id}/members/${m.id}`, { roleId: +document.activeElement.value })) }, s.roles.map(r => h('option', { value: r.id, selected: r.id === m.roleId }, r.name))) : h('em', null, s.roles.find(r => r.id === m.roleId)?.name || ''),
      can('manage_members') && m.id !== s.owner && m.id !== S.me.id && [btn('Remove', run(() => del(`servers/${s.id}/members/${m.id}`)), 'chip'), btn('Ban', run(() => del(`servers/${s.id}/members/${m.id}?ban=1`)), 'chip')])),
    s.bans.length > 0 && [h('h3', null, 'Banned'), s.bans.map(b => btn('Unban @' + b.username, run(() => del(`servers/${s.id}/bans/${b.id}`)), 'row-btn'))],
    s.isOwner ? btn('Delete server', act(async () => { if (!confirm('Delete this server for everyone?')) return; await del('servers/' + s.id); close(); await refresh(); await go('servers'); }), 'danger')
      : btn('Leave server', act(async () => { await post(`servers/${s.id}/leave`); close(); await refresh(); await go('servers'); }), 'danger'));
}
