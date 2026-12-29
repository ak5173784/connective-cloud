// End-to-end test: two real browser users against a real server. Needs Playwright + Chrome.
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(execSync('npm root -g').toString().trim() + '/x.js');
const { chromium, devices } = require('playwright');

const dir = mkdtempSync(join(tmpdir(), 'cc-')), port = 3217, base = `http://localhost:${port}`;
let log = '';
const server = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: port, DATA_DIR: dir, ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '' } });
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const code = async to => { for (let i = 0; i < 50; i++) { const m = [...log.matchAll(/\[dev (?:email|sms)\] to (\S+): .*?code: (\d{6})/g)].filter(x => x[1] === to).pop(); if (m) return m[2]; await sleep(100); } throw new Error('no code for ' + to); };
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = (p, n) => shots && p.screenshot({ path: join(shots, n + '.png') });
const errors = [];
let passed = 0; const ok = name => { passed++; console.log('  ok', name); };
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
async function user(name, phone, opts = { viewport: { width: 1280, height: 800 } }) {
  const ctx = await browser.newContext({ ...opts, permissions: ['microphone', 'camera'] });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  p.api = (path, method = 'GET', body) => p.evaluate(async ([path, method, body]) => {
    const r = await fetch('/api/' + path, { method, headers: { 'x-cc': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json() };
  }, [path, method, body]);
  await p.goto(base);
  if (name === 'asha') await shot(p, '1-welcome');
  await p.getByRole('button', { name: 'Sign up', exact: true }).click();
  const fill = (n, v) => p.fill(`[name=${n}]`, v);
  await fill('name', name[0].toUpperCase() + name.slice(1)); await fill('username', name); await fill('email', name + '@example.test');
  await fill('phone', phone); await fill('password', 'correct-horse-battery'); await fill('confirm', 'correct-horse-battery');
  await p.check('[name=terms]');
  await p.getByRole('button', { name: 'Sign up', exact: true }).click();
  await p.getByText('Check your email').waitFor();
  await fill('code', await code(name + '@example.test'));
  await p.getByRole('button', { name: 'Verify', exact: true }).click();
  await p.getByText('Your Privacy. Your Choice.').waitFor();
  return p;
}
const nav = (p, label) => p.locator('nav button', { hasText: label }).click();
const say = async (p, text) => { await p.fill('.composer textarea', text); await p.getByRole('button', { name: 'Send', exact: true }).click(); };
const sees = (p, text) => p.locator('.messages').getByText(text).first().waitFor();

try {
  await sleep(600);
  const a = await user('asha', '+919800000001'), b = await user('bilal', '+919800000002');
  ok('signup and email verification');
  await shot(a, '2-privacy');
  assert.equal(await a.locator('.choice.on').count(), 0); ok('no consent preselected');
  for (const p of [a, b]) { await p.getByRole('button', { name: 'Enable Encryption' }).click(); await p.getByRole('button', { name: 'Continue' }).click(); await p.locator('nav').waitFor(); }

  // phone verification
  await b.api('phone/start', 'POST', { phone: '+919800000002' });
  assert.equal((await b.api('phone/verify', 'POST', { phone: '+919800000002', code: await code('+919800000002') })).status, 200);
  ok('phone OTP verification');

  // contacts
  const idOf = async p => (await p.api('me')).data.id;
  const aid = await idOf(a), bid = await idOf(b);
  assert.equal((await a.api(`dm/${bid}`, 'POST', {})).status, 403); ok('no DM before being contacts');
  await nav(a, 'Contacts'); await a.fill('[name=q]', 'bilal'); await a.getByRole('button', { name: 'Find' }).click();
  await a.getByRole('button', { name: /Bilal @bilal/ }).click(); await a.getByRole('button', { name: 'Send friend request' }).click();
  await nav(b, 'Contacts'); await b.getByRole('button', { name: /Asha @asha/ }).click(); await b.getByRole('button', { name: 'Accept request' }).click();
  await sleep(500);
  assert.equal((await a.api('users/search?q=' + encodeURIComponent('+919800000002'))).data[0].username, 'bilal'); ok('friend request and phone-number search');

  // encrypted DM
  await nav(a, 'Contacts'); await a.getByRole('button', { name: /Bilal @bilal/ }).click(); await a.getByRole('button', { name: 'Message', exact: true }).click();
  await say(a, 'the secret mango plan'); await sees(a, 'the secret mango plan');
  await nav(b, 'Chats'); await b.locator('.item', { hasText: 'Asha' }).click(); await sees(b, 'the secret mango plan');
  const dm = (await a.api('convs')).data.find(c => c.type === 'dm');
  const raw = JSON.stringify((await a.api(`convs/${dm.id}/messages`)).data);
  assert.ok(dm.encrypted && !raw.includes('mango')); ok('encrypted DM: server holds ciphertext only, peer decrypts');
  assert.equal((await a.api(`convs/${dm.id}/messages`, 'POST', { body: 'plain' })).status, 400); ok('plaintext rejected in encrypted chat');
  assert.equal((await a.api(`convs/${dm.id}/summarize`, 'POST', {})).status, 403); ok('AI blocked from encrypted chat');
  await a.locator('.msg.mine .tick.read').first().waitFor(); ok('delivery and read receipts');
  await b.locator('.composer textarea').pressSequentially('hi'); await a.getByText('Bilal is typing…').waitFor(); ok('typing indicator');
  await say(b, 'got it'); await sees(a, 'got it'); ok('real-time reply');
  await shot(a, '3-encrypted-chat');

  // group: files, edit, react, delete
  const gid = (await a.api('groups', 'POST', { name: 'Design crew', members: [bid] })).data.id;
  await sleep(500);
  for (const p of [a, b]) { await nav(p, 'Chats'); await p.locator('.item', { hasText: 'Design crew' }).click(); await p.locator('.composer textarea').waitFor(); }
  await say(a, 'hello **team**'); await sees(b, 'team');
  writeFileSync(join(dir, 'brief.txt'), 'the brief');
  await a.locator('.composer input[type=file]').setInputFiles(join(dir, 'brief.txt'));
  await b.getByText(/brief\.txt/).first().waitFor(); ok('group message and file attachment');
  let msgs = (await a.api(`convs/${gid}/messages`)).data.messages;
  await a.api(`messages/${msgs[0].id}`, 'PATCH', { body: 'hello edited crew' }); await sees(b, 'hello edited crew');
  await b.api(`messages/${msgs[0].id}/react`, 'POST', { emoji: '👍' }); await a.getByRole('button', { name: '👍 1' }).waitFor();
  assert.equal((await b.api(`messages/${msgs[0].id}`, 'DELETE')).status, 403);
  await a.api(`messages/${msgs[0].id}`, 'DELETE'); await sees(b, 'This message was deleted'); ok('edit, react, delete, ownership check');
  await a.locator('.composer button', { hasText: '🎤' }).click(); await sleep(1200); await a.locator('.composer button', { hasText: '⏹' }).click();
  await b.locator('.messages audio').waitFor(); ok('voice note');

  // calls with real WebRTC media (fake camera)
  await a.locator('.pane>header button', { hasText: '🎥' }).click();
  await b.getByRole('button', { name: 'Accept' }).click();
  for (const p of [a, b]) await p.waitForFunction(() => { const v = document.querySelectorAll('.callscreen video'); return v.length === 2 && v[1].videoWidth > 0 && v[1].currentTime > 0.5; });
  ok('video call: both sides receive the other’s media');
  await shot(a, '4-video-call');
  await a.getByRole('button', { name: 'Leave', exact: true }).click(); await b.locator('.callscreen').waitFor({ state: 'detached', timeout: 3000 }).catch(async () => b.getByRole('button', { name: 'Leave', exact: true }).click());
  assert.ok((await a.api('calls')).data.length === 1); ok('call history');

  // servers
  const sid = (await a.api('servers', 'POST', { name: 'Cloud Studio', public: true })).data.id;
  await nav(b, 'Servers'); await b.locator('.line', { hasText: 'Cloud Studio' }).getByRole('button', { name: 'Join' }).click(); await b.locator('.list h2', { hasText: 'Cloud Studio' }).waitFor();
  const srv = (await b.api('servers/' + sid)).data;
  const ch = k => srv.channels.find(c => c.kind === k).id;
  assert.equal((await b.api(`convs/${ch('announcement')}/messages`, 'POST', { body: 'nope' })).status, 403);
  assert.equal((await b.api(`servers/${sid}/channels`, 'POST', { name: 'x' })).status, 403);
  assert.equal((await b.api(`servers/${sid}`, 'PATCH', { name: 'hacked' })).status, 403);
  assert.equal((await b.api(`servers/${sid}/members/${aid}`, 'DELETE')).status, 403); ok('member cannot use admin powers');
  await a.api(`convs/${ch('announcement')}/messages`, 'POST', { body: 'Launch on Friday @everyone' });
  await a.api(`convs/${ch('announcement')}/messages`, 'POST', { body: 'scheduled news', publishAt: Date.now() + 1500 });
  assert.ok(!JSON.stringify((await b.api(`convs/${ch('announcement')}/messages`)).data).includes('scheduled news'));
  await b.locator('.list button', { hasText: 'announcements' }).click(); await sees(b, 'Launch on Friday');
  await b.locator('.messages').getByText('scheduled news').waitFor({ timeout: 12000 }); ok('announcements, scheduled publishing');
  const priv = (await a.api(`servers/${sid}/channels`, 'POST', { name: 'leads', privateRoles: [] })).data.id;
  assert.equal((await b.api(`convs/${priv}/messages`)).status, 404); ok('private channel hidden');
  await a.api(`convs/${priv}/messages`, 'POST', { body: 'zebra-private' });
  assert.ok(!JSON.stringify((await b.api('search?q=zebra')).data).includes('zebra-private')); ok('search respects permissions');
  await nav(a, 'Servers'); await a.locator('.page .chip', { hasText: 'Cloud Studio' }).click(); await a.locator('.list button', { hasText: 'general' }).click();
  await say(a, 'welcome to the studio'); await shot(a, '5-server');

  const okay = async (p, path, method = 'POST', body = {}) => { const r = await p.api(path, method, body); assert.equal(r.status, 200, `${method} ${path}: ${r.data.error}`); return r.data; };
  // server apps: welcome bot, automod, tickets, create channel
  await okay(a, `servers/${sid}/apps/welcome`, 'PUT', { channel: ch('general'), message: 'Hello {user}, glad you came' });
  await okay(a, `servers/${sid}/apps/filter`, 'PUT', { words: 'badword' });
  await okay(a, `servers/${sid}/apps/tickets`, 'PUT');
  assert.equal((await b.api(`servers/${sid}/apps/filter`, 'DELETE')).status, 403);
  assert.equal((await b.api(`convs/${ch('general')}/messages`, 'POST', { body: 'a BadWord here' })).status, 400);
  await okay(b, `servers/${sid}/leave`); await okay(b, `servers/${sid}/join`);
  assert.ok(JSON.stringify(await okay(b, `convs/${ch('general')}/messages`, 'GET', null)).includes('Hello Bilal, glad you came'));
  ok('welcome bot and AutoMod');
  await b.reload(); await b.locator('nav').waitFor(); await nav(b, 'Servers'); await b.locator('.page .chip', { hasText: 'Cloud Studio' }).click();
  await b.getByRole('button', { name: 'Open a ticket' }).click(); await b.fill('[name=topic]', 'cannot upload'); await b.getByRole('button', { name: 'Create ticket' }).click();
  await sees(b, 'Ticket opened by Bilal'); await shot(b, '8-ticket');
  const ticket = (await okay(a, `servers/${sid}`, 'GET', null)).channels.find(c => c.name === 'ticket-bilal').id;
  await okay(a, `convs/${ticket}/messages`, 'POST', { body: 'we are on it' }); await sees(b, 'we are on it');
  b.once('dialog', d => d.accept()); await b.getByRole('button', { name: 'Close ticket' }).click(); await sleep(600);
  assert.equal((await b.api(`convs/${ticket}/messages`)).status, 404);
  assert.ok((await okay(a, `servers/${sid}`, 'GET', null)).channels.some(c => c.name === 'closed-bilal'));
  ok('ticket bot: private channel, staff reply, close');
  await a.reload(); await a.locator('nav').waitFor(); await nav(a, 'Servers'); await a.locator('.page .chip', { hasText: 'Cloud Studio' }).click();
  await a.getByRole('button', { name: '+ Create channel' }).click(); await a.fill('.modal [name=name]', 'ideas'); await a.getByRole('button', { name: 'Save', exact: true }).click();
  await a.locator('.list button', { hasText: 'ideas' }).waitFor(); ok('create channel from the server screen');
  await a.getByRole('button', { name: /Server settings/ }).click(); await a.getByText('Apps & bots').waitFor(); await shot(a, '9-apps'); await a.locator('.modal header button').click();

  // AI, settings, export
  await nav(a, 'AI'); await a.getByText('The assistant is not set up yet.').waitFor();
  assert.equal((await a.api('ai', 'POST', { body: 'hi' })).status, 503); ok('AI shows setup state without a key (no fake replies)');
  await nav(a, 'Settings'); await a.getByText('Connected devices').waitFor();
  assert.ok((await a.api('me/export')).data.consents.length >= 2); ok('settings, consent records, export');
  await a.getByRole('button', { name: 'Switch to light mode' }).click(); await nav(a, 'Home'); await shot(a, '6-home-light');

  // blocking
  await a.api(`block/${bid}`, 'POST', {});
  assert.equal((await b.api(`convs/${dm.id}/messages`, 'POST', { body: 'x', encrypted: true })).status, 403); ok('blocked user cannot message');

  // secondary flows
  await a.api(`block/${bid}`, 'DELETE'); await a.api(`contacts/${bid}`, 'POST', {}); await b.api(`contacts/${aid}`, 'POST', {});
  const group = (await okay(a, 'convs', 'GET', null)).find(c => c.id === gid);
  await okay(b, `groups/${gid}/members/${bid}`, 'DELETE', null); await okay(b, `join/group/${group.invite}`);
  await okay(a, `groups/${gid}`, 'PATCH', { description: 'd', adminsOnly: true });
  assert.equal((await b.api(`convs/${gid}/messages`, 'POST', { body: 'x' })).status, 403);
  const mid = (await okay(a, `convs/${gid}/messages`, 'POST', { body: 'pin me' })).id;
  for (const x of ['pin', 'star']) await okay(a, `messages/${mid}/${x}`);
  await okay(a, `messages/${mid}/forward`, 'POST', { conv: ch('general') });
  assert.equal((await okay(a, 'starred', 'GET', null)).length, 1);
  await okay(a, `convs/${gid}/prefs`, 'PATCH', { muted: true, archived: true, wallpaper: '#1f8a6b33' });
  await okay(a, `contacts/${bid}/name`, 'PUT', { name: 'Bil' }); await okay(a, `report/${bid}`, 'POST', { reason: 'test' });
  ok('group invite link, permissions, pin, star, forward, chat preferences, report');
  await okay(a, `servers/${sid}/roles`, 'POST', { name: 'Helper', perms: ['send'] });
  const role = (await okay(a, `servers/${sid}`, 'GET', null)).roles.find(r => r.name === 'Helper');
  await okay(a, `servers/${sid}/members/${bid}`, 'PATCH', { roleId: role.id });
  await okay(a, `channels/${priv}`, 'PATCH', { privateRoles: [role.id] }); await okay(b, `convs/${priv}/messages`, 'GET', null);
  await okay(a, `servers/${sid}/members/${bid}?ban=1`, 'DELETE', null);
  assert.equal((await b.api(`join/server/${srv.invite}`, 'POST', {})).status, 403);
  assert.equal((await b.api(`convs/${priv}/messages`)).status, 404);
  ok('custom roles, private channel access, ban');
  const fresh = await browser.newContext(); const f = await fresh.newPage(); await f.goto(base); f.api = a.api.bind(null); 
  const call = (path, body) => f.evaluate(async ([path, body]) => (await fetch('/api/' + path, { method: 'POST', headers: { 'x-cc': '1' }, body: JSON.stringify(body) })).status, [path, body]);
  assert.equal(await call('phone-login/start', { phone: '+919800000002' }), 200);
  assert.equal(await call('phone-login/verify', { phone: '+919800000002', code: await code('+919800000002') }), 200);
  assert.equal(await call('reset/start', { email: 'bilal@example.test' }), 200); await sleep(200);
  assert.equal(await call('reset/finish', { email: 'bilal@example.test', code: await code('bilal@example.test'), password: 'brand-new-password' }), 200);
  assert.equal((await b.api('me')).status, 401);
  assert.equal(await call('login', { identifier: '+919800000002', password: 'brand-new-password' }), 200);
  ok('phone sign-in, password reset signs out old sessions');
  assert.equal(await f.evaluate(async () => (await fetch('/api/me', { method: 'DELETE', headers: { 'x-cc': '1' }, body: JSON.stringify({ password: 'brand-new-password' }) })).status), 200);
  assert.equal(await call('login', { identifier: 'bilal@example.test', password: 'brand-new-password' }), 401);
  ok('account deletion');

  // mobile
  const m = await user('meera', '+919800000003', devices['Pixel 7']);
  await m.getByRole('button', { name: 'Skip for now' }).click(); await m.locator('nav').waitFor();
  await m.api(`join/server/${srv.invite}`, 'POST', {}); await m.reload(); await m.locator('nav').waitFor();
  await nav(m, 'Servers'); await m.locator('.page .chip', { hasText: 'Cloud Studio' }).click(); await m.locator('.list button', { hasText: 'general' }).click();
  await sees(m, 'welcome to the studio'); await shot(m, '7-mobile');
  assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok('mobile layout');

  assert.deepEqual(errors, []); ok('no browser errors');
  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error(e.message, '\nBrowser errors:', errors, '\nServer log:\n', log.slice(-1500)); process.exitCode = 1;
} finally { await browser.close(); server.kill(); }
