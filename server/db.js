import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || './data';
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(join(DATA_DIR, 'cloud.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

const U = 'REFERENCES users(id) ON DELETE CASCADE';
const C = 'REFERENCES convs(id) ON DELETE CASCADE';
const S = 'REFERENCES servers(id) ON DELETE CASCADE';
const M = 'REFERENCES messages(id) ON DELETE CASCADE';
// Append new entries to change the schema; never edit a shipped one.
const migrations = [`
CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
  phone TEXT, phone_verified INTEGER DEFAULT 0, email_verified INTEGER DEFAULT 0, password TEXT, avatar INTEGER, bio TEXT DEFAULT '',
  status TEXT DEFAULT '', phone_visibility TEXT DEFAULT 'contacts', show_presence INTEGER DEFAULT 1, receipts INTEGER DEFAULT 1,
  onboarded INTEGER DEFAULT 0, e2ee INTEGER DEFAULT 0, ai_personalize INTEGER DEFAULT 0, ai_memory TEXT DEFAULT '',
  pubkey TEXT, last_seen INTEGER, created INTEGER NOT NULL);
CREATE UNIQUE INDEX verified_phone ON users(phone) WHERE phone_verified=1;
CREATE TABLE sessions(hash TEXT PRIMARY KEY, user_id INTEGER ${U}, agent TEXT, created INTEGER, expires INTEGER);
CREATE TABLE codes(key TEXT PRIMARY KEY, hash TEXT, expires INTEGER, attempts INTEGER DEFAULT 0);
CREATE TABLE consents(id INTEGER PRIMARY KEY, user_id INTEGER ${U}, kind TEXT, granted INTEGER, version TEXT, at INTEGER);
CREATE TABLE donations(user_id INTEGER ${U}, message_id INTEGER ${M}, body TEXT, at INTEGER, PRIMARY KEY(user_id,message_id));
CREATE TABLE contacts(a INTEGER ${U}, b INTEGER ${U}, status TEXT, PRIMARY KEY(a,b));
CREATE TABLE nicknames(owner INTEGER ${U}, other INTEGER ${U}, name TEXT, PRIMARY KEY(owner,other));
CREATE TABLE blocks(a INTEGER ${U}, b INTEGER ${U}, PRIMARY KEY(a,b));
CREATE TABLE reports(id INTEGER PRIMARY KEY, reporter INTEGER ${U}, target INTEGER ${U}, reason TEXT, at INTEGER);
CREATE TABLE servers(id INTEGER PRIMARY KEY, name TEXT, icon INTEGER, description TEXT DEFAULT '', public INTEGER DEFAULT 0, owner INTEGER ${U}, invite TEXT UNIQUE);
CREATE TABLE roles(id INTEGER PRIMARY KEY, server_id INTEGER ${S}, name TEXT, perms TEXT, rank INTEGER);
CREATE TABLE server_members(server_id INTEGER ${S}, user_id INTEGER ${U}, role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL, PRIMARY KEY(server_id,user_id));
CREATE TABLE bans(server_id INTEGER ${S}, user_id INTEGER ${U}, PRIMARY KEY(server_id,user_id));
CREATE TABLE convs(id INTEGER PRIMARY KEY, type TEXT, name TEXT, description TEXT DEFAULT '', avatar INTEGER, invite TEXT UNIQUE,
  admins_only INTEGER DEFAULT 0, encrypted INTEGER DEFAULT 0, dm_key TEXT UNIQUE,
  server_id INTEGER ${S}, kind TEXT, category TEXT DEFAULT '', position INTEGER DEFAULT 0, private_roles TEXT);
CREATE TABLE members(conv_id INTEGER ${C}, user_id INTEGER ${U}, admin INTEGER DEFAULT 0, last_read INTEGER DEFAULT 0,
  last_delivered INTEGER DEFAULT 0, muted INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, wallpaper TEXT DEFAULT '', PRIMARY KEY(conv_id,user_id));
CREATE TABLE files(id INTEGER PRIMARY KEY, owner INTEGER ${U}, name TEXT, mime TEXT, size INTEGER, path TEXT, public INTEGER DEFAULT 0, at INTEGER);
CREATE TABLE messages(id INTEGER PRIMARY KEY, conv_id INTEGER ${C}, sender INTEGER ${U}, body TEXT, file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  reply_to INTEGER, forwarded INTEGER DEFAULT 0, encrypted INTEGER DEFAULT 0, ai INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0,
  edited INTEGER, deleted INTEGER DEFAULT 0, publish_at INTEGER, published INTEGER DEFAULT 1, at INTEGER);
CREATE INDEX msg_conv ON messages(conv_id,id);
CREATE TABLE reactions(message_id INTEGER ${M}, user_id INTEGER ${U}, emoji TEXT, PRIMARY KEY(message_id,user_id,emoji));
CREATE TABLE stars(user_id INTEGER ${U}, message_id INTEGER ${M}, PRIMARY KEY(user_id,message_id));
CREATE TABLE calls(id INTEGER PRIMARY KEY, conv_id INTEGER ${C}, starter INTEGER ${U}, video INTEGER, started INTEGER, ended INTEGER);
CREATE TABLE call_parts(call_id INTEGER REFERENCES calls(id) ON DELETE CASCADE, user_id INTEGER ${U}, joined INTEGER, left_at INTEGER, PRIMARY KEY(call_id,user_id));
CREATE TABLE notifications(id INTEGER PRIMARY KEY, user_id INTEGER ${U}, type TEXT, text TEXT, link TEXT, seen INTEGER DEFAULT 0, at INTEGER);
CREATE TABLE ai_chats(id INTEGER PRIMARY KEY, user_id INTEGER ${U}, title TEXT, at INTEGER);
CREATE TABLE ai_messages(id INTEGER PRIMARY KEY, chat_id INTEGER REFERENCES ai_chats(id) ON DELETE CASCADE, role TEXT, body TEXT, at INTEGER);
`, `
CREATE TABLE server_apps(server_id INTEGER ${S}, app TEXT, config TEXT, PRIMARY KEY(server_id,app));
CREATE TABLE tickets(conv_id INTEGER PRIMARY KEY ${C}, user_id INTEGER ${U}, closed INTEGER DEFAULT 0);
ALTER TABLE messages ADD COLUMN bot TEXT;
`];
let v = db.prepare('PRAGMA user_version').get().user_version;
for (; v < migrations.length; v++) db.exec(`BEGIN; ${migrations[v]}; PRAGMA user_version=${v + 1}; COMMIT;`);

const cache = new Map();
const st = sql => cache.get(sql) || cache.set(sql, db.prepare(sql)).get(sql);
export const get = (sql, ...p) => st(sql).get(...p);
export const all = (sql, ...p) => st(sql).all(...p);
export const run = (sql, ...p) => st(sql).run(...p);
