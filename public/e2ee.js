// Experimental one-to-one encryption: ECDH P-256 -> HKDF -> AES-256-GCM.
// The private key is non-extractable and lives only in this browser's IndexedDB.
import { S, api } from './lib.js';
const curve = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const enc = new TextEncoder();
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('cc-keys', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('k');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const r = fn(open.result.transaction('k', mode).objectStore('k')); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); };
  });
}
export const myKey = () => idb('readonly', s => s.get(S.me.id));
export async function hasKey() { const k = await myKey(); return !!k && k.pub === S.me.pubkey; }
export async function createKey() {
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveBits']);
  const pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
  await idb('readwrite', s => s.put({ private: pair.privateKey, pub }, S.me.id));
  await api('me/key', { method: 'PUT', body: { pubkey: pub } });
  S.me.pubkey = pub;
}
async function shared(peerPub, convId) {
  const k = await myKey(); if (!k) throw new Error('No key on this device');
  const peer = await crypto.subtle.importKey('raw', unb64(peerPub), curve, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, k.private, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('connective-cloud'), info: enc.encode('conv:' + convId) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(text, conv, peer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${conv.id}:${S.me.id}`) }, await shared(peer.pubkey, conv.id), enc.encode(text));
  return JSON.stringify({ iv: b64(iv), ct: b64(ct) });
}
export async function open(body, conv, peer, senderId) {
  try {
    const { iv, ct } = JSON.parse(body);
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(`${conv.id}:${senderId}`) }, await shared(peer.pubkey, conv.id), unb64(ct));
    return new TextDecoder().decode(out);
  } catch { return null; }
}
// Trust on first use: remember the peer key and flag any change.
const pin = peer => `cc-pin:${S.me.id}:${peer.id}`;
export function keyChanged(peer) {
  try { const old = localStorage.getItem(pin(peer)); if (!old) localStorage.setItem(pin(peer), peer.pubkey); return !!old && old !== peer.pubkey; } catch { return false; }
}
export const trust = peer => { try { localStorage.setItem(pin(peer), peer.pubkey); } catch {} };
export async function safetyCode(peer) {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode([S.me.pubkey, peer.pubkey].sort().join('|')));
  return Array.from(new Uint8Array(hash).slice(0, 12), b => String(b).padStart(3, '0')).join(' ');
}
