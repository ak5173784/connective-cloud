import { S, h, api, post, patch, del, act, btn, toast, modal, form, field, check, select, avatar, when, empty, rich, upload } from './lib.js';
import * as e2ee from './e2ee.js';
import { startCall, onCallEvent } from './calls.js';
import { chatList, chatPane, reload, showTyping, newGroup } from './chat.js';
import { serverView, serversHome } from './servers.js';

const app = document.getElementById('app');
const theme = () => { try { return localStorage.getItem('cc-theme') || 'dark'; } catch { return 'dark'; } };
const setTheme = t => { document.documentElement.dataset.theme = t; try { localStorage.setItem('cc-theme', t); } catch {} };
setTheme(theme());

// ---------- signed-out and onboarding screens ----------
const hero = (...content) => app.replaceChildren(h('div.hero', null, h('div.clouds', null, h('i'), h('i'), h('i')), h('div.card.glass', null, h('img.logo', { src: '/logo.svg', alt: 'Connective Cloud logo' }), ...content)));
function welcome() {
  const on = S.config.integrations;
  hero(h('h1', null, 'Welcome to Connective Cloud.'), h('p', null, 'Your chats, calls, communities, and AI — all in one place.'),
    btn('Log in', login, 'primary wide'), btn('Sign up', signup, 'wide'),
    btn('Continue with Google', () => on.google ? location.href = '/api/google' : setup('Google sign-in', 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_URL'), 'wide ghost'),
    btn('Continue with Phone Number', phoneLogin, 'wide ghost'), h('small', null, 'One Cloud. Every Connection.'));
}
const setup = (what, vars) => modal(what + ' needs setup', h('p', null, 'The server owner has to add these environment variables, then restart:'), h('code', null, vars), h('p', null, 'See the README for step-by-step instructions.'));
const back = () => btn('‹ Back', welcome, 'ghost');
function login() {
  hero(h('h2', null, 'Log in'), form(async v => { await post('login', { ...v, remember: !!v.remember }); await start(); },
    field('Email or verified phone', 'identifier', 'text', { required: true, autocomplete: 'username' }), field('Password', 'password', 'password', { required: true, autocomplete: 'current-password' }),
    check('Remember me', 'remember', true), h('button.primary.wide', null, 'Log in')), btn('Forgot password?', reset, 'ghost'), back());
}
function reset() {
  let mail = '';
  hero(h('h2', null, 'Reset password'), form(async v => { mail = v.email; await post('reset/start', v); toast('If that account exists, a code is on its way'); }, field('Email', 'email', 'email', { required: true }), h('button.wide', null, 'Send code')),
    form(async v => { await post('reset/finish', { ...v, email: mail }); toast('Password changed. Log in.'); login(); }, field('6-digit code', 'code', 'text', { required: true, inputMode: 'numeric' }), field('New password', 'password', 'password', { required: true, minLength: 10 }), h('button.primary.wide', null, 'Change password')), back());
}
function phoneLogin() {
  let phone = '';
  hero(h('h2', null, 'Continue with phone'), h('p', null, 'For accounts that have already verified a number. New here? Sign up first.'),
    form(async v => { phone = v.phone; await post('phone-login/start', v); toast('If that number is registered, a code is on its way'); }, field('Phone with country code', 'phone', 'tel', { required: true, placeholder: '+91…' }), h('button.wide', null, 'Send code')),
    form(async v => { await post('phone-login/verify', { phone, code: v.code }); await start(); }, field('6-digit code', 'code', 'text', { required: true, inputMode: 'numeric' }), h('button.primary.wide', null, 'Verify')), back());
}
function signup() {
  hero(h('h2', null, 'Create your account'), form(async (v, el) => {
    const pic = el.querySelector('[name=pic]').files[0];
    delete v.pic;
    await post('signup', { ...v, terms: !!v.terms });
    if (pic) S.pendingAvatar = pic;
    await start();
  }, field('Full name', 'name', 'text', { required: true }), field('Username', 'username', 'text', { required: true, minLength: 3 }), field('Email', 'email', 'email', { required: true }),
    field('Phone number with country code', 'phone', 'tel', { required: true, placeholder: '+91…' }), field('Password (10+ characters)', 'password', 'password', { required: true, minLength: 10 }),
    field('Confirm password', 'confirm', 'password', { required: true }), field('Profile picture (optional)', 'pic', 'file', { accept: 'image/*' }),
    check('I accept the Terms and Privacy Policy', 'terms', false, { required: true }), btn('Read the Privacy Policy', privacy, 'ghost'), h('button.primary.wide', null, 'Sign up')), back());
}
const privacy = () => modal('Privacy Policy (draft template)',
  h('p', null, 'The operator of this server must replace this draft with a reviewed policy before public launch.'),
  h('p', null, 'We store your account details, contacts, messages, files and call history so the app can work. Encrypted chats are stored as ciphertext; we still see who messaged whom and when.'),
  h('p', null, 'Text is sent to our AI provider only when you ask the assistant: AI chats, @ai mentions, AI channels and chat summaries. Summaries include other members’ messages.'),
  h('p', null, 'Data is shared to improve AI only if you turn on AI Personalization and then pick specific messages. Turning it off deletes what you shared from our queue.'),
  h('p', null, 'You can export or delete your account in Settings.'));
function verifyEmail() {
  hero(h('h2', null, 'Check your email'), h('p', null, `Enter the code sent to ${S.me.email}.`, !S.config.integrations.email && ' Email is not configured: in development the code is printed in the server terminal.'),
    form(async v => { await post('verify-email', v); await start(); }, field('6-digit code', 'code', 'text', { required: true, inputMode: 'numeric' }), h('button.primary.wide', null, 'Verify')),
    btn('Send a new code', act(() => post('verify-email/resend'), 'Code sent')), btn('Log out', logout, 'ghost'));
}
function onboarding() {
  const choice = { e2ee: false, ai: false };
  const card = (key, icon, title, text, label) => {
    const b = btn(label, () => { choice[key] = !choice[key]; b.textContent = choice[key] ? '✓ Selected' : label; el.classList.toggle('on', choice[key]); b.setAttribute('aria-pressed', choice[key]); }, 'wide');
    b.setAttribute('aria-pressed', false);
    const el = h('div.choice.glass', null, h('span.icon', null, icon), h('h3', null, title), h('p', null, text), b);
    return el;
  };
  const finish = async (e, a) => { if (e && !await e2ee.hasKey()) await e2ee.createKey(); await patch('me', { e2ee: e, aiPersonalize: a, onboarded: true }); await start(); };
  app.replaceChildren(h('div.hero', null, h('div.clouds', null, h('i'), h('i'), h('i')), h('div.onboard', null,
    h('h1', null, 'Your Privacy. Your Choice.'), h('p', null, 'Choose how your conversations stay private and how you want to help improve our AI.'),
    h('div.choices', null,
      card('e2ee', '🔒', 'Maximum Privacy', 'Encrypt new one-to-one chats, when both people have a key, so the server stores only ciphertext. Cloud AI cannot read them. Experimental: not yet independently audited.', 'Enable Encryption'),
      card('ai', '✨', 'Help Improve Our AI', 'Optionally pick individual messages to share for improving our AI. Nothing is shared automatically, and you can withdraw at any time.', 'Enable AI Personalization')),
    h('div.row.center', null, btn('Skip for now', act(() => finish(false, false))), btn('Continue', act(() => finish(choice.e2ee, choice.ai)), 'primary')),
    h('div.row.center', null, btn('Privacy Policy', privacy, 'ghost'), btn('Learn More', () => modal('How this works',
      h('p', null, 'Encryption covers text in one-to-one chats. Groups, channels, attachments and calls signalling are not covered (calls themselves use WebRTC transport encryption).'),
      h('p', null, 'Your key stays in this browser. If you clear site data or switch devices, older encrypted messages cannot be read.'),
      h('p', null, 'Because a web app’s code comes from the server, you are trusting the operator not to ship altered code.')), 'ghost')))));
}

// ---------- main app ----------
export async function refresh() {
  [S.convs, S.servers, S.notes] = await Promise.all([api('convs'), api('servers'), api('notifications')]);
  S.names = Object.fromEntries(S.convs.flatMap(c => c.members.map(m => [m.id, m.name])));
}
export async function go(view, id = null) {
  S.view = view; S.open = view === 'chats' ? id : null;
  if (view === 'server') S.server = id;
  await paint();
}
const NAV = [['home', '🏠', 'Home'], ['chats', '💬', 'Chats'], ['calls', '📞', 'Calls'], ['contacts', '👥', 'Contacts'], ['servers', '🌐', 'Servers'], ['ai', '✨', 'AI'], ['notifications', '🔔', 'Alerts'], ['settings', '⚙️', 'Settings']];
let painting = 0;
async function paint() {
  const run = ++painting;
  const unread = S.convs.reduce((n, c) => n + c.unread, 0), alerts = S.notes.filter(n => !n.seen).length;
  const nav = h('nav', null,
    h('button.me', { onclick: () => go('settings'), title: 'Your profile' }, avatar(S.me.name, S.me.avatar, true)),
    NAV.map(([v, icon, label]) => h('button', { class: S.view === v || (v === 'servers' && S.view === 'server') ? 'active' : '', onclick: () => go(v) }, h('span', null, icon), h('small', null, label),
      v === 'chats' && unread > 0 && h('em.badge', null, unread), v === 'notifications' && alerts > 0 && h('em.badge', null, alerts))));
  const main = h('main', { class: 'view-' + S.view + (S.open ? ' has-open' : '') }, h('p.loading', null, 'Loading…'));
  const old = app.querySelector('main');
  if (old && S.view === old.dataset.view) app.querySelector('nav').replaceWith(nav); else app.replaceChildren(h('div.shell', null, nav, main));
  let content;
  try {
    if (S.view === 'chats') content = [chatList(), S.open ? await chatPane(S.open) : h('section.pane.blank', null, empty('Select a chat to start messaging'))];
    else if (S.view === 'server') content = await serverView(S.server);
    else content = await ({ home, calls, contacts, servers: serversHome, ai, notifications, settings }[S.view])();
  } catch (e) { content = empty(e.message); }
  if (run !== painting) return;
  const target = app.querySelector('main');
  target.className = main.className; target.dataset.view = S.view;
  target.replaceChildren(...[content].flat());
}
export const page = (title, ...content) => h('section.page', null, h('h1', null, title), ...content);

function home() {
  const found = h('div');
  const search = form(async v => {
    const r = await api('search?q=' + encodeURIComponent(v.q));
    const people = v.q.length > 2 ? await api('users/search?q=' + encodeURIComponent(v.q)) : [];
    try { const hist = JSON.parse(localStorage.getItem('cc-search') || '[]'); localStorage.setItem('cc-search', JSON.stringify([v.q, ...hist.filter(x => x !== v.q)].slice(0, 6))); } catch {}
    const type = v.type, show = t => type === 'all' || type === t;
    found.replaceChildren(...[
      show('people') && people.map(p => btn('👤 ' + p.name + ' @' + p.username, () => userCard(p.id), 'row-btn')),
      show('servers') && r.servers.map(s => btn('🌐 ' + s.name, () => go('server', s.id), 'row-btn')),
      show('channels') && r.channels.map(c => btn('# ' + c.name, () => openChannel(c.server_id, c.id), 'row-btn')),
      r.messages.filter(m => show('messages') || (type === 'files' && m.file)).map(m => btn(`💬 ${m.senderName}: ${m.body || m.file?.name}`, () => openConv(m.conv), 'row-btn'))].flat().filter(Boolean));
    if (!found.children.length) found.append(empty('No results. Encrypted messages are never searched by the server.'));
  }, h('div.row', null, h('input', { name: 'q', placeholder: 'Search people, messages, files, announcements, servers', required: true, minLength: 2, list: 'history' }),
    h('select', { name: 'type' }, ['all', 'people', 'messages', 'files', 'servers', 'channels'].map(t => h('option', null, t))), h('button.primary', null, 'Search')));
  let hist = []; try { hist = JSON.parse(localStorage.getItem('cc-search') || '[]'); } catch {}
  const online = [...new Map(S.convs.flatMap(c => c.members).filter(m => m.online && m.id !== S.me.id).map(m => [m.id, m])).values()];
  return page(`Hello, ${S.me.name.split(' ')[0]}`, h('p.muted', null, S.me.status || 'One Cloud. Every Connection.'),
    search, h('datalist', { id: 'history' }, hist.map(q => h('option', { value: q }))), found,
    h('div.row.wrap', null, btn('New group', newGroup), btn('Find people', () => go('contacts')), btn('Create a server', () => go('servers')), btn('Ask Cloud AI', () => go('ai')),
      btn('⭐ Starred messages', act(async () => { const list = await api('starred'); modal('Starred', list.length ? list.map(m => btn(`${m.senderName}: ${m.encrypted ? 'Encrypted message' : m.body || m.file?.name}`, () => { document.querySelector('.backdrop').remove(); openConv(m.conv); }, 'row-btn')) : empty('Nothing starred yet')); }))),
    h('h3', null, 'Online now'), h('div.row.wrap', null, online.length ? online.map(u => btn(u.name, () => userCard(u.id), 'chip')) : empty('None of your chat contacts are online')),
    h('h3', null, 'Recent conversations'), S.convs.slice(0, 5).map(c => btn(`${c.name}${c.unread ? ` (${c.unread})` : ''}`, () => go('chats', c.id), 'row-btn')),
    h('h3', null, 'Your servers'), h('div.row.wrap', null, S.servers.map(s => btn(s.name, () => go('server', s.id), 'chip'))));
}
const openChannel = async (server, channel) => { S.channel = channel; await go('server', server); };
async function openConv(id) {
  if (S.convs.some(c => c.id === id)) return go('chats', id);
  for (const s of S.servers) { const d = await api('servers/' + s.id); if (d.channels.some(c => c.id === id)) return openChannel(s.id, id); }
}
export async function userCard(id) {
  const u = await api('users/' + id);
  const run = (fn, done) => act(async () => { await fn(); close(); await refresh(); await paint(); }, done);
  const close = modal(u.name, h('div.row', null, avatar(u.name, u.avatar, u.online), h('span', null, '@' + u.username, h('br'), h('small', null, u.status))),
    h('p', null, u.bio), u.phone && h('p', null, '📱 ' + u.phone), h('small', null, 'Joined ' + new Date(u.created).toLocaleDateString()),
    u.relation === 'accepted' ? [btn('Message', act(async () => { const r = await post('dm/' + id); close(); await refresh(); await go('chats', r.id); }), 'primary'),
      form(async v => { await api(`contacts/${id}/name`, { method: 'PUT', body: v }); close(); await refresh(); await paint(); }, field('Saved as', 'name', 'text', { value: u.name }), h('button', null, 'Save name')),
      btn('Remove contact', run(() => del('contacts/' + id)), 'row-btn')]
      : u.relation === 'outgoing' ? empty('Friend request sent') : [btn(u.relation === 'incoming' ? 'Accept request' : 'Send friend request', run(() => post('contacts/' + id), 'Done'), 'primary'),
        u.relation === 'incoming' && btn('Reject', run(() => del('contacts/' + id)), 'row-btn')],
    btn('Block', run(() => post('block/' + id), 'Blocked'), 'row-btn'),
    btn('Report', () => { const c2 = modal('Report ' + u.name, form(async v => { await post('report/' + id, v); c2(); toast('Report sent to the server operator'); }, field('What happened?', 'reason', 'textarea', { required: true }), h('button.danger', null, 'Send report'))); }, 'row-btn'));
}
async function contacts() {
  const data = await api('contacts'); const found = h('div');
  const row = u => btn(`${u.name} @${u.username}${u.online ? ' · online' : ''}`, () => userCard(u.id), 'row-btn');
  const group = (title, rel) => { const list = data.contacts.filter(c => c.relation === rel); return list.length ? [h('h3', null, title), list.map(row)] : []; };
  return page('Contacts', form(async v => { const r = await api('users/search?q=' + encodeURIComponent(v.q)); found.replaceChildren(...(r.length ? r.map(row) : [empty('No one found. Phone search needs the full number with country code.')])); },
    h('div.row', null, h('input', { name: 'q', placeholder: 'Username or +phone number', required: true, minLength: 3 }), h('button.primary', null, 'Find'))), found,
    navigator.contacts?.select ? btn('Check phone contacts (you choose which)', act(async () => {
      const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true }); const hits = [];
      for (const p of picked.slice(0, 30)) for (const tel of p.tel.slice(0, 2)) if (tel.startsWith('+')) hits.push(...await api('users/search?q=' + encodeURIComponent(tel.replace(/[\s()-]/g, ''))));
      found.replaceChildren(...(hits.length ? hits.map(row) : [empty('None of those numbers are discoverable')]));
    })) : h('small.muted', null, 'Importing phone contacts is only possible in some mobile browsers. Search by number instead.'),
    group('Requests for you', 'incoming'), group('Friends', 'accepted'), group('Sent requests', 'outgoing'),
    !data.contacts.length && empty('No contacts yet'));
}
async function calls() {
  const list = await api('calls');
  return page('Calls', list.length ? list.map(c => h('div.row.line', null, h('span.grow', null, h('b', null, c.convName || (c.starter === S.me.id ? S.convs.find(x => x.id === c.conv_id)?.name : c.starterName) || 'Call'),
    h('small', null, `${c.video ? 'Video' : 'Voice'} · ${!c.joined ? 'Missed' : c.starter === S.me.id ? 'Outgoing' : 'Incoming'} · ${when(c.started)}${c.ended && c.joined ? ` · ${Math.round((c.ended - c.started) / 1000)}s` : ''}`)),
    btn('Call back', () => startCall(c.conv_id, S.convs.find(x => x.id === c.conv_id)?.name || 'Call', !!c.video)))) : empty('No calls yet. Start one from a chat.'));
}
async function ai() {
  if (!S.config.integrations.ai) return page('Cloud AI', h('div.banner.warn', null, 'The assistant is not set up yet.'), h('p', null, 'The server owner needs to set OPENAI_API_KEY or ANTHROPIC_API_KEY (and optionally AI_MODEL) and restart. The key stays on the server.'));
  const chats = await api('ai'); const id = chats.some(c => c.id === S.aiChat) ? S.aiChat : null;
  const msgs = id ? await api('ai/' + id) : [];
  const input = h('textarea', { name: 'body', rows: 3, required: true, placeholder: 'Ask anything: draft, translate, summarize, study, code…' });
  return page('Cloud AI',
    h('div.row.wrap', null, btn('+ New', () => { S.aiChat = null; paint(); }, 'chip'), chats.map(c => btn(c.title, () => { S.aiChat = c.id; paint(); }, 'chip' + (c.id === id ? ' on' : '')))),
    h('div.messages', null, msgs.length ? msgs.map(m => h('div.msg', { class: m.role === 'user' ? 'mine' : '' }, h('div.text', null, rich(m.body)))) : empty('Start a conversation')),
    form(async v => { const r = await post('ai', { chat: id, body: v.body }); S.aiChat = r.chat; await paint(); }, input,
      h('div.row.wrap', null, ['Draft a message: ', 'Translate into Hindi: ', 'Explain simply: ', 'Brainstorm ideas for: '].map(p => btn(p.split(':')[0], () => { input.value = p; input.focus(); }, 'chip')), h('button.primary', null, 'Send'))),
    chats.length > 0 && btn('Clear all AI history', act(async () => { if (confirm('Delete all AI conversations?')) { await del('ai'); S.aiChat = null; await paint(); } }), 'danger'));
}
async function notifications() {
  S.notes = await api('notifications');
  const list = S.notes;
  post('notifications/seen').then(() => { S.notes = S.notes.map(n => ({ ...n, seen: 1 })); });
  return page('Notifications', 'Notification' in window && Notification.permission !== 'granted' && btn('Turn on browser alerts (while the app is open)', act(async () => { await Notification.requestPermission(); await paint(); })),
    list.length ? list.map(n => btn(`${n.seen ? '' : '● '}${n.text} · ${when(n.at)}`, () => follow(n.link), 'row-btn')) : empty('Nothing yet'));
}
async function follow(link) {
  const [kind, value] = String(link).split(':');
  if (kind === 'conv') return openConv(+value);
  if (kind === 'invite') return act(async () => { const r = await post('join/server/' + value); await refresh(); await go('server', r.id); })();
  if (kind) go(kind);
}
async function logout() { await post('logout').catch(() => {}); S.me = null; S.ws?.close(); welcome(); }
async function settings() {
  const u = S.me, [devices, { blocked }] = await Promise.all([api('me/devices'), api('contacts')]);
  const update = async body => { S.me = await patch('me', body); await paint(); };
  const toggle = (label, key) => check(label, key, u[key], { onchange: act(async e => { if (key === 'e2ee' && e.target.checked && !await e2ee.hasKey()) await e2ee.createKey(); await update({ [key]: e.target.checked }); }, 'Saved') });
  let phone = u.phone || '';
  return page('Settings',
    h('h3', null, 'Profile'), h('div.row', null, avatar(u.name, u.avatar), h('span', null, '@' + u.username, h('br'), h('small', null, `${u.email} · joined ${new Date(u.created).toLocaleDateString()}`))),
    field('Profile picture', 'pic', 'file', { accept: 'image/*', onchange: act(async e => update({ avatar: (await upload(e.target.files[0], true)).id }), 'Picture updated') }),
    form(async v => { await update(v); toast('Saved'); }, field('Full name', 'name', 'text', { value: u.name }), field('Bio', 'bio', 'text', { value: u.bio }), field('Status', 'status', 'text', { value: u.status }), h('button.primary', null, 'Save profile')),
    h('h3', null, 'Phone number'), h('p', null, u.phoneVerified ? `${u.phone} ✓ verified` : `${u.phone || 'No number'} · not verified`),
    h('small.muted', null, 'A web browser cannot read or control your SIM. Numbers are linked by sending a one-time SMS code.'),
    form(async v => { phone = v.phone; await post('phone/start', v); toast('Code sent'); }, field('Phone with country code', 'phone', 'tel', { value: phone, required: true }), h('button', null, 'Send code')),
    form(async v => { await post('phone/verify', { phone, code: v.code }); S.me = await api('me'); await paint(); toast('Number verified'); }, field('SMS code', 'code', 'text', { required: true, inputMode: 'numeric' }), h('button', null, 'Verify number')),
    h('h3', null, 'Privacy'),
    h('label.field', null, h('span', null, 'Who can see and find my phone number'), h('select', { onchange: act(e => update({ phoneVisibility: e.target.value }), 'Saved') }, ['everyone', 'contacts', 'nobody'].map(v => h('option', { selected: v === u.phoneVisibility }, v)))),
    toggle('Show when I am online and last seen', 'showPresence'), toggle('Send read receipts', 'receipts'),
    h('h3', null, 'Encryption'), toggle('Encrypt new one-to-one chats (experimental)', 'e2ee'),
    btn('Create a new key on this device', act(async () => { if (confirm('Messages encrypted with your old key become unreadable. Continue?')) await e2ee.createKey(); }, 'Done')),
    h('h3', null, 'AI'), toggle('AI Personalization: let me pick messages to share', 'aiPersonalize'),
    form(async v => { await update(v); toast('Saved'); }, field('AI memory: facts you want Cloud AI to remember (leave empty for none)', 'aiMemory', 'textarea', { value: u.aiMemory }), h('button', null, 'Save memory')),
    h('h3', null, 'Appearance and notifications'), btn(theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', () => { setTheme(theme() === 'dark' ? 'light' : 'dark'); paint(); }),
    h('p.muted', null, 'Mute individual chats and channels from their ⋯ menu.'),
    h('h3', null, 'Blocked users'), blocked.length ? blocked.map(b => h('div.row', null, h('span.grow', null, b.name), btn('Unblock', act(async () => { await del('block/' + b.id); await paint(); })))) : empty('No one is blocked'),
    h('h3', null, 'Connected devices'), devices.map(d => h('div.row.line', null, h('span.grow', null, h('small', null, (d.current ? 'This device · ' : '') + d.agent.slice(0, 80))), !d.current && btn('Sign out', act(async () => { await del('me/devices/' + d.id); await paint(); })))),
    h('h3', null, 'Security'), form(async (v, el) => { await post('me/password', v); el.reset(); toast('Password changed; other devices signed out'); }, u.hasPassword && field('Current password', 'current', 'password'), field('New password', 'password', 'password', { minLength: 10, required: true }), h('button', null, 'Change password')),
    h('h3', null, 'Your data'), btn('Export my data', act(async () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(await api('me/export'), null, 2)], { type: 'application/json' })), download: 'connective-cloud-export.json' }); a.click(); })),
    btn('Delete account', () => { modal('Delete account', h('p', null, 'This permanently removes your account, messages, files and any servers you own.'), form(async v => { await api('me', { method: 'DELETE', body: v }); location.reload(); }, field(u.hasPassword ? 'Your password' : `Type your username (${u.username})`, 'password', u.hasPassword ? 'password' : 'text', { required: true }), h('button.danger', null, 'Delete forever'))); }, 'danger'),
    btn('Log out', logout));
}

// ---------- live updates ----------
let timer, pending = new Set();
function changed(conv) {
  if (conv) pending.add(conv);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const ids = pending; pending = new Set();
    await refresh();
    for (const id of ids) await reload(id);
    const typing = document.activeElement?.matches('input,textarea,select');
    if (S.view === 'chats') { document.querySelector('aside.list')?.replaceWith(chatList()); }
    if (S.view === 'server' && !typing) await paint();
    else if (!typing && ['home', 'contacts', 'calls', 'notifications'].includes(S.view)) await paint();
    else updateBadges();
  }, 120);
}
function updateBadges() {
  const set = (i, n) => { const b = document.querySelectorAll('nav>button')[i]; if (!b) return; b.querySelector('em')?.remove(); if (n) b.append(h('em.badge', null, n)); };
  set(2, S.convs.reduce((n, c) => n + c.unread, 0)); set(7, S.notes.filter(n => !n.seen).length);
}
function connect() {
  const ws = S.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t.startsWith('call:')) { onCallEvent(m); if (m.t === 'call:ended') changed(); }
    else if (m.t === 'typing') showTyping(m);
    else if (m.t === 'toast') toast(m.text, true);
    else if (m.t === 'notify') { toast(m.text); if (window.Notification?.permission === 'granted' && document.hidden) new Notification(m.text); changed(); }
    else changed(m.conv);
  };
  ws.onopen = () => changed(S.open);
  ws.onclose = () => { if (S.me && S.ws === ws) setTimeout(() => S.me && connect(), 2000); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me && S.open) reload(S.open); });

async function start() {
  S.config = await api('config');
  try { S.me = await api('me'); } catch { S.me = null; return welcome(); }
  if (!S.me.emailVerified) return verifyEmail();
  if (S.pendingAvatar) { try { S.me = await patch('me', { avatar: (await upload(S.pendingAvatar, true)).id }); } catch (e) { toast(e.message, true); } S.pendingAvatar = null; }
  if (!S.me.onboarded) return onboarding();
  await refresh(); connect();
  const invite = /^#join-(group|server)-([\w-]+)$/.exec(location.hash);
  if (invite) { history.replaceState(null, '', '/'); try { const r = await post(`join/${invite[1]}/${invite[2]}`); await refresh(); return go(invite[1] === 'group' ? 'chats' : 'server', r.id); } catch (e) { toast(e.message, true); } }
  app.replaceChildren(); await go('home');
}
start();
