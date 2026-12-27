// Native Web Crypto for message encryption. Hybrid key agreement lives in handshake.js.
export const MAX_CHARS = 4000;
const FRAME_BYTES = 16384;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function encode64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function decode64(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Ungültige Kodierung.');
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}
export async function importKey(bytes) {
  if (bytes.length !== 32) throw new Error('Ungültiger Schlüssel.');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function fingerprint(bytes, room) {
  const data = encoder.encode(`${room}:${encode64(bytes)}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  data.fill(0);
  return [...hash.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('').match(/.{4}/g).join(' ');
}
const aad = (room, recipient, id) => encoder.encode(JSON.stringify(['1312chat', 2, room, recipient, id]));
export async function encryptMessage(key, room, recipient, text) {
  if (!text.trim() || text.length > MAX_CHARS) throw new Error('Bitte 1 bis 4.000 Zeichen eingeben.');
  const content = encoder.encode(text);
  const frame = new Uint8Array(FRAME_BYTES);
  new DataView(frame.buffer).setUint32(0, content.length);
  frame.set(content, 4);
  content.fill(0);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const id = crypto.randomUUID();
  try {
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(room, recipient, id), tagLength: 128 }, key, frame);
    return { id, iv: encode64(iv), ciphertext: encode64(encrypted) };
  } finally { frame.fill(0); }
}
export async function decryptMessage(key, room, recipient, packet) {
  const iv = decode64(packet.iv);
  const encrypted = decode64(packet.ciphertext);
  if (iv.length !== 12 || encrypted.length !== FRAME_BYTES + 16) throw new Error('Ungültige Nachricht.');
  const frame = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(room, recipient, packet.id), tagLength: 128 }, key, encrypted));
  try {
    const length = new DataView(frame.buffer).getUint32(0);
    if (length > FRAME_BYTES - 4) throw new Error('Ungültige Nachricht.');
    const text = decoder.decode(frame.subarray(4, 4 + length));
    if (!text.trim() || text.length > MAX_CHARS) throw new Error('Ungültige Nachricht.');
    return text;
  } finally { frame.fill(0); encrypted.fill(0); }
}
