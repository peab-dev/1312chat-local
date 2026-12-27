import { encode64 } from './crypto.js';
import { HandshakeError } from './handshake.js';
const encoder = new TextEncoder();
export function validateGate(gate) {
  if (!gate || typeof gate.round !== 'string' || !/^[a-f0-9]{32}$/.test(gate.round)
    || !Array.isArray(gate.numbers) || gate.numbers.length !== 5 || new Set(gate.numbers).size !== 5
    || !gate.numbers.every(number => Number.isInteger(number) && number >= 1 && number <= 99)
    || !['selected', 'peerSelected', 'unlocked'].every(key => typeof gate[key] === 'boolean')
    || !Number.isSafeInteger(gate.mismatches) || gate.mismatches < 0
    || (gate.unlocked && (!gate.selected || !gate.peerSelected || typeof gate.commit !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(gate.commit)))) {
    throw new HandshakeError('Die Zahlenauswahl fehlt oder ist ungültig. Bitte den Server mit chatstart neu starten.');
  }
  return gate;
}
export async function numberCommit(material, room, gate, number) {
  validateGate(gate);
  if (!gate.numbers.includes(number)) throw new HandshakeError('Bitte eine der fünf angebotenen Zahlen wählen.');
  // Keep the actual choice private. The server can compare these opaque HMAC values,
  // but cannot test the five candidate numbers without the browser's confirmation key.
  const message = encoder.encode(JSON.stringify(['1312chat', 2, 'number-gate', room, gate.round, gate.numbers, number]));
  return encode64(await crypto.subtle.sign('HMAC', material.confirmation, message));
}
