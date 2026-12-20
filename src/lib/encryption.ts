import { supabase } from "@/integrations/supabase/client";

const DATABASE_NAME = "connective-cloud-encryption";
const STORE_NAME = "identity-keys";

type StoredIdentityKey = {
  userId: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "userId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open secure device storage"));
  });
}

async function readIdentityKey(userId: string): Promise<StoredIdentityKey | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(userId);
    request.onsuccess = () => {
      database.close();
      resolve((request.result as StoredIdentityKey | undefined) ?? null);
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error("Could not read the device encryption key"));
    };
  });
}

async function writeIdentityKey(record: StoredIdentityKey) {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not save the device encryption key"));
    };
  });
}

export async function hasLocalEncryptionKey(userId: string) {
  return Boolean(await readIdentityKey(userId));
}

export async function ensureEncryptionKey(userId: string) {
  const existing = await readIdentityKey(userId);
  if (existing) return existing.publicKey;
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
  await writeIdentityKey({ userId, privateKey: pair.privateKey, publicKey: pair.publicKey });
  const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const { error } = await supabase.from("encryption_keys").upsert({ user_id: userId, public_key: JSON.parse(JSON.stringify(publicKey)) });
  if (error) throw error;
  return pair.publicKey;
}

async function getPeerPublicKey(peerId: string) {
  const { data, error } = await supabase.from("encryption_keys").select("public_key").eq("user_id", peerId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This member has not enabled encryption on their device yet.");
  return crypto.subtle.importKey("jwk", data.public_key as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
}

async function sharedKey(userId: string, peerId: string) {
  const identity = await readIdentityKey(userId);
  if (!identity) throw new Error("This device does not hold your private encryption key.");
  const peerPublicKey = await getPeerPublicKey(peerId);
  return crypto.subtle.deriveKey({ name: "ECDH", public: peerPublicKey }, identity.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function toBase64(value: ArrayBuffer | Uint8Array) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function encryptTextForPeer(userId: string, peerId: string, text: string) {
  const key = await sharedKey(userId, peerId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return { body: toBase64(encrypted), iv: toBase64(iv) };
}

export async function decryptTextFromPeer(userId: string, peerId: string, body: string, iv: string) {
  const key = await sharedKey(userId, peerId);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, key, fromBase64(body));
  return new TextDecoder().decode(decrypted);
}

export async function encryptionSafetyCode(userId: string, peerId: string) {
  const [{ data: own }, { data: peer }] = await Promise.all([
    supabase.from("encryption_keys").select("public_key").eq("user_id", userId).maybeSingle(),
    supabase.from("encryption_keys").select("public_key").eq("user_id", peerId).maybeSingle(),
  ]);
  if (!own || !peer) throw new Error("Both members need an encryption key to calculate a safety code.");
  const material = JSON.stringify([own.public_key, peer.public_key].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("").match(/.{1,8}/g)?.join(" ") ?? "";
}
