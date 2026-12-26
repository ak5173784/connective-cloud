export const S = { me: null, config: null, convs: [], servers: [], notes: [], open: null, view: 'home', typing: {} };
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(3).filter(k => k != null && k !== false));
  return el;
}
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api/' + path, { method, headers: { 'x-cc': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = p => api(p, { method: 'DELETE' });
export function toast(text, bad) {
  const t = h('div.toast', { class: bad ? 'bad' : '' }, text);
  document.getElementById('toasts').append(t); setTimeout(() => t.remove(), 4500);
}
// Run an action with the button disabled and errors shown.
export const act = (fn, done) => async e => {
  e?.preventDefault?.(); const b = e?.submitter || (e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null);
  if (b) b.disabled = true;
  try { await fn(e); if (done) toast(done); } catch (err) { toast(err.message, true); }
  if (b) b.disabled = false;
};
export async function upload(file, isPublic) {
  const res = await fetch('/api/upload' + (isPublic ? '?public=1' : ''), { method: 'POST', body: file,
    headers: { 'x-cc': '1', 'x-filename': encodeURIComponent(file.name || 'file'), 'content-type': file.type || 'application/octet-stream' } });
  const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
}
export const btn = (label, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);
export const field = (label, name, type = 'text', extra = {}) => h('label.field', null, h('span', null, label), h(type === 'textarea' ? 'textarea' : 'input', { name, ...(type === 'textarea' ? {} : { type }), ...extra }));
export const check = (label, name, checked, extra = {}) => h('label.check', null, h('input', { type: 'checkbox', name, checked, ...extra }), h('span', null, label));
export const select = (label, name, options, value) => h('label.field', null, h('span', null, label), h('select', { name }, options.map(o => {
  const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, t);
})));
export const form = (onsubmit, ...kids) => h('form', { onsubmit: act(async e => onsubmit(Object.fromEntries(new FormData(e.target)), e.target)) }, ...kids);
export function modal(title, ...content) {
  const close = () => back.remove();
  const back = h('div.backdrop', { onclick: e => e.target === back && close() },
    h('div.modal.glass', { role: 'dialog', 'aria-label': title }, h('header', null, h('h2', null, title), btn('✕', close, 'ghost')), ...content));
  document.body.append(back); return close;
}
export const avatar = (name, fileId, online) => h('span.avatar', { class: online ? 'on' : '' },
  fileId ? h('img', { src: '/files/' + fileId, alt: '' }) : (name || '?').trim().slice(0, 1).toUpperCase());
export const time = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const when = t => new Date(t).toDateString() === new Date().toDateString() ? time(t) : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
export const empty = text => h('p.empty', null, text);
// Safe mini-markdown: **bold**, *italic*, `code`, links and mentions. Builds nodes only.
export function rich(text) {
  return String(text).split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|https?:\/\/[^\s]+|@[\w.]+)/g).map(p => {
    if (/^\*\*.+\*\*$/.test(p)) return h('b', null, p.slice(2, -2));
    if (/^\*.+\*$/.test(p)) return h('i', null, p.slice(1, -1));
    if (/^`.+`$/.test(p)) return h('code', null, p.slice(1, -1));
    if (/^https?:/.test(p)) return h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p);
    if (/^@[\w.]+$/.test(p)) return h('span.mention', null, p);
    return p;
  });
}
