import { S, h, api, post, patch, del, act, btn, toast, modal, form, field, select, check, avatar, time, when, empty, rich, upload } from './lib.js';
import * as e2ee from './e2ee.js';
import { startCall, send } from './calls.js';
import { go, refresh, userCard } from './app.js';

const EMOJI = '😀 😂 🥰 😎 🤔 😭 😡 👍 👎 🙏 👏 🔥 ❤️ 🎉 ✅ ☁️'.split(' ');
const STICKERS = '🐶 🐱 🦄 🚀 🌈 🍕 🎂 ⚽ 💯 🥳 🤝 🌙'.split(' ');
const peerOf = c => c?.type === 'dm' ? c.members.find(m => m.id !== S.me.id) : null;
let state = null; // the open conversation

export function chatList() {
  const list = h('div.items');
  let filter = '', archived = false;
  const paint = () => {
    const rows = S.convs.filter(c => c.archived === archived && c.name.toLowerCase().includes(filter));
    list.replaceChildren(...rows.map(c => h('button.item', { class: S.open === c.id ? 'active' : '', onclick: () => go('chats', c.id) },
      avatar(c.name, c.avatar, peerOf(c)?.online),
      h('span.grow', null, h('b', null, (c.encrypted ? '🔒 ' : '') + c.name), h('small', null, preview(c))),
      h('span.meta', null, c.last && h('small', null, when(c.last.at)), c.unread > 0 && h('em.badge', null, c.unread), c.muted && '🔕'))),
      rows.length ? '' : empty(archived ? 'No archived chats' : 'No chats yet. Add a contact, then message them.'));
  };
  paint();
  return h('aside.list', null, h('header', null, h('h2', null, 'Chats'), btn('+ Group', newGroup, 'primary')),
    h('input.search', { placeholder: 'Filter chats', oninput: e => { filter = e.target.value.toLowerCase(); paint(); } }),
    btn('Archived / Active', () => { archived = !archived; paint(); }, 'ghost'), list);
}
const preview = c => !c.last ? 'No messages yet' : c.last.deleted ? 'Message deleted' : c.last.encrypted ? 'Encrypted message' : c.last.body || '📎 Attachment';

export async function newGroup() {
  const { contacts } = await api('contacts'); const friends = contacts.filter(c => c.relation === 'accepted');
  const close = modal('New group', form(async (v, el) => {
    const members = [...el.querySelectorAll('[data-id]:checked')].map(i => +i.dataset.id);
    const pic = el.querySelector('[name=pic]').files[0];
    const r = await post('groups', { name: v.name, description: v.description, members, avatar: pic ? (await upload(pic, true)).id : null });
    close(); await refresh(); go('chats', r.id);
  }, field('Group name', 'name', 'text', { required: true }), field('Description', 'description'), field('Picture', 'pic', 'file', { accept: 'image/*' }),
    friends.length ? friends.map(f => check(f.name, 'm', false, { 'data-id': f.id })) : empty('Add contacts first to invite them, or share the invite link later.'),
    h('button.primary', null, 'Create group')));
}

export async function chatPane(convId) {
  const box = h('section.pane'); const scroller = h('div.messages'); const top = h('header'), banner = h('div'), composer = h('div.composer');
  box.append(top, banner, scroller, composer);
  state = { id: convId, box, scroller, top, banner, composer, older: [], reply: null, edit: null, typing: h('small.typing') };
  await load(true);
  return box;
}
export async function reload(convId) { if (state?.id === convId && state.box.isConnected) await load(false); }
export function showTyping(m) {
  if (state?.id !== m.conv) return;
  state.typing.textContent = `${m.name} is typing…`; clearTimeout(state.tt); state.tt = setTimeout(() => state.typing.textContent = '', 3000);
}

async function load(first) {
  const s = state;
  const data = await api(`convs/${s.id}/messages`);
  if (s !== state) return;
  const conv = S.convs.find(c => c.id === s.id);
  s.data = data; s.conv = conv || { id: s.id, type: 'channel', name: data.channel.name, encrypted: false, members: [], muted: data.channel.muted };
  s.peer = peerOf(s.conv);
  s.ready = s.conv.encrypted && await e2ee.hasKey() && !!s.peer?.pubkey;
  s.changed = s.ready && e2ee.keyChanged(s.peer);
  const older = s.older.filter(m => m.id < (data.messages[0]?.id ?? Infinity));
  const msgs = [...older, ...data.messages];
  if (s.conv.encrypted) await Promise.all([...msgs, ...data.pinned].map(m => decrypt(m, s)));
  if (s !== state) return;
  const atBottom = first || s.scroller.scrollHeight - s.scroller.scrollTop - s.scroller.clientHeight < 80;
  header(s); banners(s);
  s.scroller.style.background = s.conv.wallpaper || '';
  s.scroller.replaceChildren(...[data.more && btn('Load earlier messages', act(async () => {
    const r = await api(`convs/${s.id}/messages?before=${msgs[0].id}`); s.older = [...r.messages, ...msgs.filter(m => !data.messages.some(x => x.id === m.id))]; await load(false);
  }), 'ghost'), ...msgs.map(m => bubble(m, s)), !msgs.length && empty('No messages yet. Say hello.')].filter(Boolean));
  if (atBottom) s.scroller.scrollTop = s.scroller.scrollHeight;
  const mode = `${data.post}|${s.conv.encrypted}|${s.ready}|${s.changed}`;
  if (s.mode !== mode) { s.mode = mode; compose(s); }
  if (!document.hidden) { await post(`convs/${s.id}/read`).catch(() => {}); if (conv?.unread) refresh(); }
}
async function decrypt(m, s) {
  if (!m.encrypted || m.deleted) return;
  const text = s.ready ? await e2ee.open(m.body, s.conv, s.peer, m.sender) : null;
  m.failed = text == null; m.body = text ?? '🔒 Cannot decrypt on this device';
  if (m.reply?.encrypted) m.reply.body = 'Encrypted message';
}

function header(s) {
  const c = s.conv, p = s.peer, channel = s.data.channel;
  const sub = channel ? channel.description || channel.kind : p ? (p.online ? 'online' : p.lastSeen ? 'last seen ' + when(p.lastSeen) : p.status || '') : `${c.members.length} members`;
  const voice = channel && ['voice', 'video'].includes(channel.kind);
  s.top.replaceChildren(...[
    btn('‹', () => go(channel ? 'server' : 'chats', channel ? S.server : null), 'ghost back'),
    h('button.title', { onclick: () => channel ? null : p ? userCard(p.id) : groupInfo(c) }, avatar(c.name, c.avatar, p?.online),
      h('span', null, h('b', null, (channel ? '# ' : c.encrypted ? '🔒 ' : '') + c.name), h('small', null, sub), s.typing)),
    voice ? btn('Join ' + channel.kind, () => startCall(c.id, c.name, channel.kind === 'video'), 'primary')
      : !channel && [btn('📞', () => startCall(c.id, c.name, false), 'ghost'), btn('🎥', () => startCall(c.id, c.name, true), 'ghost')],
    channel?.ticket && btn('Close ticket', act(async () => { if (!confirm('Close this ticket?')) return; await post(`channels/${c.id}/close`); await refresh(); await go('server', S.server); }, 'Ticket closed'), 'chip'),
    btn('⋯', () => menu(s), 'ghost')].flat().filter(Boolean));
}
function banners(s) {
  const out = [];
  if (s.conv.encrypted && !s.ready) out.push(h('div.banner.warn', null, s.peer?.pubkey ? 'This device does not have your encryption key. Older messages stay locked.' : 'Waiting for the other person’s key.',
    btn('Create a key on this device', act(async () => { await e2ee.createKey(); s.mode = null; await load(false); }))));
  if (s.changed) out.push(h('div.banner.warn', null, 'Their safety code changed. Compare codes before sending.',
    btn('Show code', async () => modal('Safety code', h('p.code', null, await e2ee.safetyCode(s.peer)))), btn('Accept new key', () => { e2ee.trust(s.peer); s.mode = null; load(false); })));
  if (s.data.pinned.length) out.push(h('div.banner', null, '📌 ', s.data.pinned.at(-1).body.slice(0, 90) || 'Attachment', s.data.pinned.length > 1 ? ` (+${s.data.pinned.length - 1})` : ''));
  s.banner.replaceChildren(...out);
}

function attachment(f) {
  const src = '/files/' + f.id;
  if (/^image\/(png|jpeg|gif|webp)/.test(f.mime)) return h('a', { href: src, target: '_blank' }, h('img.media', { src, alt: f.name }));
  if (f.mime.startsWith('video/')) return h('video.media', { src, controls: true });
  if (f.mime.startsWith('audio/')) return h('audio', { src, controls: true });
  return h('a.doc', { href: src }, `📄 ${f.name} (${Math.ceil(f.size / 1024)} KB)`);
}
function ticks(m, s) {
  if (m.sender !== S.me.id || s.data.channel) return '';
  const others = s.conv.members.filter(x => x.id !== S.me.id);
  if (others.length && others.every(x => x.lastRead >= m.id)) return h('span.tick.read', { title: 'Read' }, '✓✓');
  if (others.length && others.every(x => x.lastDelivered >= m.id)) return h('span.tick', { title: 'Delivered' }, '✓✓');
  return h('span.tick', { title: 'Sent' }, '✓');
}
function bubble(m, s) {
  const mine = m.sender === S.me.id && !m.ai;
  if (m.deleted) return h('div.msg', { class: mine ? 'mine' : '' }, h('i.muted', null, 'This message was deleted'));
  const big = !m.file && m.body.length <= 8 && /^(\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u.test(m.body);
  const reads = s.data.channel?.readBy;
  return h('div.msg', { class: mine ? 'mine' : '', 'data-id': m.id },
    !mine && s.conv.type !== 'dm' && h('b.who', null, m.senderName),
    m.forwarded && h('small.muted', null, '↪ Forwarded'),
    m.reply && h('blockquote', null, h('b', null, m.reply.name), ' ', m.reply.body.slice(0, 80)),
    m.file && attachment(m.file),
    m.body && h('div.text', { class: big ? 'big' : '' }, rich(m.body)),
    h('div.foot', null, m.pinned && '📌', m.starred && '⭐', m.scheduled && h('span', null, '🕒 Scheduled ' + new Date(m.scheduled).toLocaleString()), m.edited && 'edited ', time(m.at), ticks(m, s),
      reads && h('span', null, ` · read by ${reads.filter(r => r.last_read >= m.id && r.user_id !== m.sender).length}`),
      btn('⌄', () => messageMenu(m, s), 'ghost more')),
    m.reactions.length > 0 && h('div.reactions', null, m.reactions.map(r => btn(`${r.emoji} ${r.n}`, act(() => post(`messages/${m.id}/react`, { emoji: r.emoji })), r.mine ? 'chip on' : 'chip'))));
}
function messageMenu(m, s) {
  const mine = m.sender === S.me.id && !m.ai;
  const run = (fn, done) => act(async () => { close(); await fn(); await load(false); }, done);
  const item = (label, fn) => btn(label, fn, 'row-btn');
  const close = modal('Message',
    h('div.row.wrap', null, EMOJI.slice(0, 16).map(e => btn(e, run(() => post(`messages/${m.id}/react`, { emoji: e })), 'ghost'))),
    item('Reply', () => { close(); s.reply = m; s.edit = null; compose(s); }),
    !m.failed && item('Copy', act(async () => { close(); await navigator.clipboard.writeText(m.body); }, 'Copied')),
    !s.conv.encrypted && item('Forward', () => { close(); forward(m); }),
    mine && !m.failed && item('Edit', () => { close(); s.edit = m; s.reply = null; compose(s); }),
    item(m.starred ? 'Unstar' : 'Star', run(() => post(`messages/${m.id}/star`))),
    (s.conv.type === 'dm' || s.data.manage) && item(m.pinned ? 'Unpin' : 'Pin', run(() => post(`messages/${m.id}/pin`))),
    (mine || (s.conv.type !== 'dm' && s.data.manage)) && item('Delete for everyone', run(() => del(`messages/${m.id}`))),
    mine && S.me.aiPersonalize && !m.encrypted && m.body && item('Share this message to improve AI', run(() => post(`messages/${m.id}/donate`), 'Shared. Turn AI Personalization off to delete it.')));
}
function forward(m) {
  const close = modal('Forward to', S.convs.filter(c => !c.encrypted).map(c => btn(c.name, act(async () => { await post(`messages/${m.id}/forward`, { conv: c.id }); close(); }, 'Forwarded'), 'row-btn')));
}

function compose(s) {
  const d = s.data;
  if (!d.post) return s.composer.replaceChildren(empty(s.data.channel ? 'Only people with permission can post here.' : 'You cannot send messages in this chat.'));
  if (s.conv.encrypted && (!s.ready || s.changed)) return s.composer.replaceChildren(empty('Sending is paused until the encryption warning above is resolved.'));
  const input = h('textarea', { rows: 1, placeholder: s.conv.encrypted ? 'Encrypted message' : d.channel?.kind === 'ai' ? 'Ask Cloud AI' : 'Message', value: s.edit?.body || s.draft || '' });
  const when_ = d.channel?.kind === 'announcement' ? h('input', { type: 'datetime-local', title: 'Schedule for later' }) : null;
  let last = 0;
  input.oninput = () => { s.draft = input.value; if (Date.now() - last > 2000) { last = Date.now(); send({ t: 'typing', conv: s.id }); } };
  const submit = async (text = input.value.trim(), fileId) => {
    if (!text && !fileId) return;
    const body = s.conv.encrypted ? await e2ee.seal(text, s.conv, s.peer) : text;
    if (s.edit) await patch(`messages/${s.edit.id}`, { body });
    else await post(`convs/${s.id}/messages`, { body, fileId, encrypted: s.conv.encrypted, replyTo: s.reply?.id, publishAt: when_?.value ? new Date(when_.value).getTime() : null });
    s.draft = ''; s.reply = s.edit = null; compose(s); await load(false); s.scroller.scrollTop = s.scroller.scrollHeight;
    s.composer.querySelector('textarea')?.focus();
  };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); act(() => submit())(); } };
  const attach = async f => { const up = await upload(f); await submit(input.value.trim(), up.id); };
  const picker = h('input', { type: 'file', hidden: true, onchange: act(e => attach(e.target.files[0])) });
  const emoji = () => { const close = modal('Emoji and stickers', h('div.row.wrap', null, EMOJI.map(e => btn(e, () => { input.value += e; s.draft = input.value; close(); }, 'ghost'))),
    h('h3', null, 'Stickers'), h('div.row.wrap', null, STICKERS.map(e => btn(e, act(async () => { close(); await submit(e); }), 'ghost sticker')))); };
  const mic = btn('🎤', act(async () => {
    if (s.rec) return s.rec.stop();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); const chunks = [];
    s.rec = new MediaRecorder(stream); s.rec.ondataavailable = e => chunks.push(e.data);
    s.rec.onstop = act(async () => { stream.getTracks().forEach(t => t.stop()); const type = s.rec.mimeType.split(';')[0] || 'audio/webm'; s.rec = null; mic.textContent = '🎤'; if (s === state) await attach(new File(chunks, 'voice-note.' + type.split('/')[1], { type })); });
    s.rec.start(); mic.textContent = '⏹';
  }), 'ghost');
  s.composer.replaceChildren(...[
    (s.reply || s.edit) && h('div.context', null, s.edit ? 'Editing message' : `Replying to ${s.reply.senderName}: ${s.reply.body.slice(0, 60)}`, btn('✕', () => { s.reply = s.edit = null; compose(s); }, 'ghost')),
    when_ && h('div.context', null, 'Schedule (optional)', when_),
    h('div.row', null, btn('😊', emoji, 'ghost'), !s.conv.encrypted && [btn('📎', () => picker.click(), 'ghost'), picker, mic], input, btn('Send', act(() => submit()), 'primary'))].filter(Boolean));
}

function menu(s) {
  const c = s.conv, p = s.peer, channel = s.data.channel;
  const item = (label, fn) => btn(label, fn, 'row-btn');
  const pref = body => act(async () => { close(); await patch(`convs/${s.id}/prefs`, body); await refresh(); await load(false); });
  const close = modal(c.name,
    item(c.muted ? 'Unmute notifications' : 'Mute notifications', pref({ muted: !c.muted })),
    !channel && item(c.archived ? 'Unarchive' : 'Archive', pref({ archived: !c.archived })),
    !channel && h('div.row.wrap', null, 'Wallpaper', [['None', ''], ['Sky', '#1d4e8933'], ['Mint', '#1f8a6b33'], ['Dusk', '#6b3fa033']].map(([n, v]) => btn(n, pref({ wallpaper: v }), 'chip'))),
    !c.encrypted && item('AI summary of this chat', act(async () => { close(); toast('Sending recent messages to the AI provider…'); const r = await post(`convs/${s.id}/summarize`); modal('Summary', h('div.text', null, rich(r.summary))); })),
    c.type === 'dm' && !c.encrypted && item('Turn on encryption (experimental)', act(async () => { if (!await e2ee.hasKey()) await e2ee.createKey(); await post(`convs/${s.id}/encrypt`); close(); await refresh(); await load(false); }, 'Encryption is on for new messages')),
    c.encrypted && p?.pubkey && item('Verify safety code', act(async () => { close(); modal('Safety code', h('p', null, 'Compare this with the other person over another channel. They should match.'), h('p.code', null, await e2ee.safetyCode(p))); })),
    c.type === 'group' && item('Group info and members', () => { close(); groupInfo(c); }),
    p && item('View profile', () => { close(); userCard(p.id); }));
}
async function groupInfo(c) {
  const { contacts } = await api('contacts');
  const media = state.data.messages.filter(m => m.file);
  const link = c.invite && `${location.origin}/#join-group-${c.invite}`;
  const again = async () => { close(); await refresh(); const n = S.convs.find(x => x.id === c.id); if (n) { await load(false); groupInfo(n); } else go('chats'); };
  const run = fn => act(async () => { await fn(); await again(); });
  const close = modal(c.name, h('p', null, c.description || 'No description'),
    link && h('p', null, 'Invite link: ', h('code', null, link)),
    c.admin && form(async v => { await patch(`groups/${c.id}`, { name: v.name, description: v.description, adminsOnly: !!v.adminsOnly }); await again(); },
      field('Name', 'name', 'text', { value: c.name }), field('Description', 'description', 'text', { value: c.description }), check('Only admins can send messages', 'adminsOnly', c.adminsOnly),
      field('New picture', 'pic', 'file', { accept: 'image/*', onchange: act(async e => { await patch(`groups/${c.id}`, { avatar: (await upload(e.target.files[0], true)).id }); await again(); }) }), h('button.primary', null, 'Save')),
    h('h3', null, 'Members'),
    c.members.map(m => h('div.row', null, avatar(m.name, m.avatar), h('span.grow', null, m.name, m.admin ? ' · admin' : ''),
      c.admin && m.id !== S.me.id && [btn(m.admin ? 'Remove admin' : 'Make admin', run(() => patch(`groups/${c.id}/members/${m.id}`, { admin: !m.admin })), 'chip'), btn('Remove', run(() => del(`groups/${c.id}/members/${m.id}`)), 'chip')])),
    c.admin && contacts.filter(f => f.relation === 'accepted' && !c.members.some(m => m.id === f.id)).map(f => btn('+ Add ' + f.name, run(() => post(`groups/${c.id}/members/${f.id}`)), 'row-btn')),
    media.length > 0 && [h('h3', null, 'Recent media'), h('div.gallery', null, media.map(m => attachment(m.file)))],
    btn('Leave group', run(() => del(`groups/${c.id}/members/${S.me.id}`)), 'danger'));
}
