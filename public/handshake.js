import { Aes256Gcm, CipherSuite, HkdfSha256, XWing } from './vendor/hpke.js';
import { encode64, decode64, importKey } from './crypto.js';

export const PROTOCOL = 2;
export const PUBLIC_KEY_BYTES = 1216;
export const ENCAPSULATION_BYTES = 1120;
const encoder = new TextEncoder();
const suite = new CipherSuite({ kem: new XWing(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
const info = (room) => encoder.encode(JSON.stringify(['1312chat', PROTOCOL, 'X-Wing/HPKE-SHA256/AES256GCM', room]));

export class HandshakeError extends Error {}
export function invitationFragment(room, token, pin) {
  return `#invite=${encode64(encoder.encode(JSON.stringify({ v: PROTOCOL, room, token, pin })))}`;
}
export function parseInvitation(fragment) {
  if (typeof fragment !== 'string' || fragment.length > 2048 || !fragment.startsWith('#invite=')) throw new HandshakeError('Ungültige Einladung.');
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode64(fragment.slice(8))));
  if (!value || value.v !== PROTOCOL || Object.keys(value).sort().join(',') !== 'pin,room,token,v'
    || typeof value.room !== 'string' || !/^[a-f0-9]{32}$/.test(value.room)
    || typeof value.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.token)
    || typeof value.pin !== 'string') throw new HandshakeError('Ungültige Einladung.');
  fixedBytes(value.pin, 32);
  return value;
}
function fixedBytes(text, length) {
  try {
    const bytes = decode64(text);
    if (bytes.length !== length || encode64(bytes) !== text) throw new Error();
    return bytes;
  } catch { throw new HandshakeError('Ungültige Daten beim Schlüsselaustausch.'); }
}
async function publicPin(bytes) {
  return encode64(await crypto.subtle.digest('SHA-256', bytes));
}
async function material(context) {
  const raw = await Promise.all(['recipient-a', 'recipient-b', 'confirmation', 'comparison'].map(async (label) =>
    new Uint8Array(await context.export(encoder.encode(`1312chat/v2/${label}`), 32))));
  try {
    const [a, b, confirmation] = await Promise.all([
      importKey(raw[0]), importKey(raw[1]),
      crypto.subtle.importKey('raw', raw[2], { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
    ]);
    const code = [...raw[3].subarray(0, 12)].map(byte => byte.toString(16).padStart(2, '0')).join('').match(/.{4}/g).join(' ');
    return { keys: { a, b }, confirmation, code };
  } finally { raw.forEach(bytes => bytes.fill(0)); }
}
const proofText = (room, role) => encoder.encode(JSON.stringify(['1312chat', PROTOCOL, 'key-confirmation', room, role]));
export async function makeProof(value, room, role) {
  if (!['a', 'b'].includes(role)) throw new HandshakeError('Ungültige Teilnehmerrolle.');
  return encode64(await crypto.subtle.sign('HMAC', value.confirmation, proofText(room, role)));
}
export async function checkProof(value, room, role, proof) {
  if (!['a', 'b'].includes(role)) throw new HandshakeError('Ungültige Teilnehmerrolle.');
  if (!await crypto.subtle.verify('HMAC', value.confirmation, fixedBytes(proof, 32), proofText(room, role))) {
    throw new HandshakeError('Die Schlüsselbestätigung ist ungültig. Bitte ein neues Gespräch erstellen.');
  }
}
export async function createOffer() {
  const pair = await suite.kem.generateKeyPair();
  const bytes = new Uint8Array(await suite.kem.serializePublicKey(pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: encode64(bytes), pin: await publicPin(bytes) };
}
export async function acceptOffer(publicKey, expectedPin, room) {
  const bytes = fixedBytes(publicKey, PUBLIC_KEY_BYTES);
  if (await publicPin(bytes) !== expectedPin) {
    throw new HandshakeError('Der öffentliche Schlüssel passt nicht zur Einladung. Beitritt abgebrochen.');
  }
  const key = await suite.kem.deserializePublicKey(bytes);
  const context = await suite.createSenderContext({ recipientPublicKey: key, info: info(room) });
  const value = await material(context);
  return { ...value, flight: { protocol: PROTOCOL, enc: encode64(context.enc), proofB: await makeProof(value, room, 'b') } };
}
export async function completeOffer(offer, flight, room) {
  if (flight.protocol !== PROTOCOL || !offer.privateKey) throw new HandshakeError('Ungültiger Schlüsselaustausch.');
  try {
    const context = await suite.createRecipientContext({ recipientKey: offer.privateKey, enc: fixedBytes(flight.enc, ENCAPSULATION_BYTES), info: info(room) });
    const value = await material(context);
    await checkProof(value, room, 'b', flight.proofB);
    return value;
  } catch {
    throw new HandshakeError('Der Schlüsselaustausch konnte nicht bestätigt werden. Bitte ein neues Gespräch erstellen.');
  } finally {
    // Drop our reference to the ephemeral private key; JS cannot guarantee physical erasure.
    offer.privateKey = null;
  }
}
