import { get, run } from './db.js';
import { now, fail, push, notify, access, audience } from './core.js';

const rooms = new Map(); // convId -> { id, peers: Map(userId -> ws) }
const peersOf = room => [...room.peers.keys()];
export const activeRoom = convId => rooms.get(convId);

export function leave(ws) {
  const room = rooms.get(ws.room); if (!room || room.peers.get(ws.uid) !== ws) return;
  const conv = ws.room; ws.room = null; room.peers.delete(ws.uid);
  run('UPDATE call_parts SET left_at=? WHERE call_id=? AND user_id=?', now(), room.id, ws.uid);
  push(peersOf(room), { t: 'call:left', conv, user: ws.uid });
  const type = get('SELECT type FROM convs WHERE id=?', conv)?.type;
  if (room.peers.size === 0 || (type === 'dm' && room.peers.size < 2)) {
    for (const p of room.peers.values()) p.room = null;
    rooms.delete(conv);
    run('UPDATE calls SET ended=? WHERE id=?', now(), room.id);
    if (type && type !== 'channel') {
      for (const id of audience(conv)) if (!get('SELECT joined FROM call_parts WHERE call_id=? AND user_id=?', room.id, id)?.joined) notify(id, 'missed', 'Missed call', 'calls');
      push(audience(conv), { t: 'call:ended', conv });
    }
  }
}
export function handleCall(ws, m) {
  if (m.t === 'call:leave') return leave(ws);
  if (m.t === 'call:signal') { // relay only between two people in the same call
    const room = rooms.get(ws.room);
    room?.peers.get(m.to)?.send(JSON.stringify({ t: 'call:signal', conv: ws.room, from: ws.uid, data: m.data }));
    return;
  }
  const a = access(ws.uid, +m.conv), conv = a.conv.id;
  if (m.t === 'call:reject') {
    const room = rooms.get(conv); if (!room || room.peers.has(ws.uid)) return;
    run('INSERT OR IGNORE INTO call_parts(call_id,user_id) VALUES(?,?)', room.id, ws.uid);
    push(peersOf(room), { t: 'call:rejected', conv, user: ws.uid });
    if (a.conv.type === 'dm') for (const p of [...room.peers.values()]) leave(p);
    return;
  }
  if (m.t !== 'call:join') return;
  if (!a.post) fail(403, 'You cannot call here');
  if (a.conv.type === 'channel' && !['voice', 'video'].includes(a.conv.kind)) fail(400, 'Not a voice or video channel');
  leave(ws);
  let room = rooms.get(conv), fresh = false;
  if (!room) {
    fresh = true;
    room = { id: Number(run('INSERT INTO calls(conv_id,starter,video,started) VALUES(?,?,?,?)', conv, ws.uid, +!!m.video, now()).lastInsertRowid), peers: new Map() };
    rooms.set(conv, room);
  }
  if (room.peers.size >= 8 && !room.peers.has(ws.uid)) fail(409, 'This call is full (8 people)');
  if (room.peers.has(ws.uid)) leave(room.peers.get(ws.uid));
  rooms.set(conv, room);
  const others = peersOf(room);
  room.peers.set(ws.uid, ws); ws.room = conv;
  run('INSERT OR REPLACE INTO call_parts(call_id,user_id,joined) VALUES(?,?,?)', room.id, ws.uid, now());
  ws.send(JSON.stringify({ t: 'call:joined', conv, peers: others }));
  if (fresh && a.conv.type !== 'channel') {
    const me = get('SELECT name FROM users WHERE id=?', ws.uid);
    const ids = audience(conv).filter(id => id !== ws.uid);
    push(ids, { t: 'call:ring', conv, from: me.name, video: !!m.video, group: a.conv.name });
  }
}
