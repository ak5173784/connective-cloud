import { S, h, btn, toast, modal } from './lib.js';
let call = null; // { conv, stream, peers, video, ... }
const root = () => document.getElementById('call');
export const send = m => S.ws?.readyState === 1 ? S.ws.send(JSON.stringify(m)) : toast('Not connected', true);

export async function startCall(conv, title, video) {
  if (call) return toast('You are already in a call', true);
  if (!navigator.mediaDevices?.getUserMedia) return toast('Calls need HTTPS (or localhost) and a supported browser', true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false }); }
  catch { return toast('Allow microphone' + (video ? ' and camera' : '') + ' access to join the call', true); }
  call = { conv, title, stream, camera: stream.getVideoTracks()[0] || null, facing: 'user', peers: new Map(), started: Date.now(), video };
  call.timer = setInterval(() => { const el = document.getElementById('duration'); if (el) { const s = Math.floor((Date.now() - call.started) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 1000);
  draw(); send({ t: 'call:join', conv, video });
}
function hangup(tell = true) {
  if (!call) return;
  if (tell) send({ t: 'call:leave' });
  clearInterval(call.timer);
  call.stream.getTracks().forEach(t => t.stop()); call.screen?.stop();
  for (const p of call.peers.values()) p.pc.close();
  call = null; root().replaceChildren();
}
function peer(id, offerer) {
  if (call.peers.has(id)) return call.peers.get(id);
  const pc = new RTCPeerConnection({ iceServers: S.config.ice });
  const p = { pc, media: new MediaStream(), ice: [] };
  call.peers.set(id, p);
  pc.onicecandidate = e => e.candidate && send({ t: 'call:signal', to: id, data: { candidate: e.candidate } });
  pc.ontrack = e => { p.media.addTrack(e.track); draw(); };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') toast('Connection failed. A TURN server may be needed on this network.', true); draw(); };
  if (offerer) {
    const video = call.screen || call.camera;
    pc.addTransceiver(call.stream.getAudioTracks()[0], { direction: 'sendrecv', streams: [call.stream] });
    pc.addTransceiver(video || 'video', { direction: 'sendrecv', streams: [call.stream] });
  }
  return p;
}
async function signal(from, data) {
  const p = peer(from, false), pc = p.pc;
  if (data.candidate) { if (pc.remoteDescription) await pc.addIceCandidate(data.candidate); else p.ice.push(data.candidate); return; }
  await pc.setRemoteDescription(data.sdp);
  for (const c of p.ice.splice(0)) await pc.addIceCandidate(c);
  if (data.sdp.type === 'offer') {
    for (const t of pc.getTransceivers()) {
      t.direction = 'sendrecv';
      await t.sender.replaceTrack(t.receiver.track.kind === 'audio' ? call.stream.getAudioTracks()[0] : call.screen || call.camera);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    send({ t: 'call:signal', to: from, data: { sdp: pc.localDescription } });
  }
}
let queue = Promise.resolve();
export function onCallEvent(m) {
  if (m.t === 'call:ring') return ring(m);
  if (m.t === 'call:ended') { document.querySelector(`[data-ring="${m.conv}"]`)?.remove(); if (call?.conv === m.conv) hangup(false); return; }
  if (!call || call.conv !== m.conv) return;
  queue = queue.then(async () => {
    if (!call) return;
    if (m.t === 'call:joined') for (const id of m.peers) {
      const { pc } = peer(id, true);
      await pc.setLocalDescription(await pc.createOffer());
      send({ t: 'call:signal', to: id, data: { sdp: pc.localDescription } });
    }
    if (m.t === 'call:signal') await signal(m.from, m.data);
    if (m.t === 'call:left') { call.peers.get(m.user)?.pc.close(); call.peers.delete(m.user); draw(); }
    if (m.t === 'call:rejected') toast('Call declined');
  }).catch(e => { console.error(e); toast('Call setup problem', true); });
}
function ring(m) {
  if (call?.conv === m.conv) return;
  const card = h('div.ring.glass', { 'data-ring': m.conv }, h('b', null, `${m.from} is calling`), h('small', null, `${m.video ? 'Video' : 'Voice'} call${m.group ? ' · ' + m.group : ''}`),
    h('div.row', null, btn('Accept', () => { card.remove(); if (call) hangup(); startCall(m.conv, m.group || m.from, m.video); }, 'ok'),
      btn('Decline', () => { card.remove(); send({ t: 'call:reject', conv: m.conv }); }, 'danger')));
  document.body.append(card);
  if (Notification?.permission === 'granted' && document.hidden) new Notification(`${m.from} is calling`);
  setTimeout(() => card.remove(), 45000);
}
function tile(label, stream, muted) {
  const video = h('video', { autoplay: true, playsInline: true, muted });
  video.srcObject = stream;
  const speaker = call.sink;
  if (speaker && !muted && video.setSinkId) video.setSinkId(speaker).catch(() => {});
  return h('figure', null, video, h('figcaption', null, label));
}
const names = id => S.names?.[id] || 'Participant';
async function swapVideo(track) { for (const p of call.peers.values()) await p.pc.getTransceivers()[1]?.sender.replaceTrack(track); }
function local() { return new MediaStream([...call.stream.getAudioTracks(), ...[call.screen || call.camera].filter(Boolean)]); }
function draw() {
  if (!call) return;
  const mic = call.stream.getAudioTracks()[0];
  const toggleCam = async () => {
    try {
      if (!call.camera) { call.camera = (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0]; call.stream.addTrack(call.camera); if (!call.screen) await swapVideo(call.camera); }
      else call.camera.enabled = !call.camera.enabled;
    } catch { toast('Camera not available', true); }
    draw();
  };
  const share = async () => {
    if (call.screen) { call.screen.stop(); call.screen = null; await swapVideo(call.camera); return draw(); }
    try { call.screen = (await navigator.mediaDevices.getDisplayMedia({ video: true })).getVideoTracks()[0]; } catch { return; }
    call.screen.onended = async () => { if (!call) return; call.screen = null; await swapVideo(call.camera); draw(); };
    await swapVideo(call.screen); draw();
  };
  const flip = async () => {
    call.facing = call.facing === 'user' ? 'environment' : 'user';
    try {
      const t = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: call.facing } })).getVideoTracks()[0];
      if (call.camera) { call.stream.removeTrack(call.camera); call.camera.stop(); }
      call.camera = t; call.stream.addTrack(t); if (!call.screen) await swapVideo(t); draw();
    } catch { toast('Could not switch camera', true); }
  };
  const speakers = async () => {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
    const close = modal('Speaker', list.length && HTMLMediaElement.prototype.setSinkId ? list.map((d, i) => btn(d.label || `Speaker ${i + 1}`, () => { call.sink = d.deviceId; close(); draw(); }, 'row-btn')) : h('p', null, 'This browser does not allow choosing the speaker. Use your device controls.'));
  };
  root().replaceChildren(h('div.callscreen', null,
    h('header', null, h('b', null, call.title), h('span', { id: 'duration' }, '0:00'), h('small', null, call.peers.size ? `${call.peers.size + 1} in call` : 'Waiting for others…')),
    h('div.grid', { class: 'n' + Math.min(call.peers.size + 1, 4) }, tile('You', local(), true), [...call.peers].map(([id, p]) => tile(names(id), p.media, false))),
    h('footer', null,
      btn(mic.enabled ? '🎙 Mute' : '🔇 Unmute', () => { mic.enabled = !mic.enabled; draw(); }),
      btn(call.camera?.enabled ? '📷 Camera off' : '📷 Camera on', toggleCam),
      navigator.mediaDevices.getDisplayMedia && btn(call.screen ? '🖥 Stop sharing' : '🖥 Share screen', share),
      btn('🔄 Flip', flip), btn('🔊 Speaker', speakers),
      btn('⛶ Fullscreen', () => document.fullscreenElement ? document.exitFullscreen() : root().firstChild.requestFullscreen?.()),
      btn('Leave', () => hangup(), 'danger'))));
}
