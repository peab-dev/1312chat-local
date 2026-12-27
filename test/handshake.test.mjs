import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { CipherSuite, HkdfSha256, Aes256Gcm } from '@hpke/core';
import { XWing } from '@hpke/hybridkem-x-wing';
import { createOffer, acceptOffer, completeOffer, makeProof, checkProof, invitationFragment, parseInvitation } from '../public/handshake.js';
import { encryptMessage, decryptMessage, decode64, encode64 } from '../public/crypto.js';
import { numberCommit, validateGate } from '../public/gate.js';
const room = 'a'.repeat(32);
const flip = (value) => { const bytes = decode64(value); bytes[0] ^= 1; return encode64(bytes); };

test('hybrid agreement produces matching nonextractable directional keys without a key in the invitation', async () => {
  const a = await createOffer();
  const token = randomBytes(32).toString('base64url');
  const invite = parseInvitation(invitationFragment(room, token, a.pin));
  assert.deepEqual(Object.keys(invite).sort(), ['pin', 'room', 'token', 'v']);
  assert.equal(invite.v, 2);
  const b = await acceptOffer(a.publicKey, invite.pin, room);
  const material = await completeOffer(a, b.flight, room);
  assert.equal(material.code, b.code);
  assert.match(material.code, /^[a-f0-9]{4}( [a-f0-9]{4}){5}$/);
  assert.equal(a.privateKey, null);
  assert.equal(material.keys.a.extractable, false);
  assert.equal(b.keys.b.extractable, false);
  await checkProof(b, room, 'a', await makeProof(material, room, 'a'));
  const packet = await encryptMessage(material.keys.b, room, 'b', 'Automatisch abgesichert');
  assert.equal(await decryptMessage(b.keys.b, room, 'b', packet), 'Automatisch abgesichert');
  await assert.rejects(() => decryptMessage(b.keys.a, room, 'b', packet));
});
test('public key pin rejects server key substitution before invitation consumption', async () => {
  const a = await createOffer(); const attacker = await createOffer();
  await assert.rejects(() => acceptOffer(attacker.publicKey, a.pin, room));
  await assert.rejects(() => acceptOffer(a.publicKey, attacker.pin, room));
  await assert.rejects(() => acceptOffer(a.publicKey.slice(1), a.pin, room));
});
test('hybrid handshake rejects altered encapsulations, confirmations, rooms, algorithms and wrong private keys', async () => {
  for (const change of ['enc', 'proof', 'room', 'version', 'private']) {
    const a = await createOffer();
    const b = await acceptOffer(a.publicKey, a.pin, room);
    const flight = { ...b.flight };
    let targetRoom = room;
    if (change === 'enc') flight.enc = flip(flight.enc);
    if (change === 'proof') flight.proofB = flip(flight.proofB);
    if (change === 'room') targetRoom = 'b'.repeat(32);
    if (change === 'version') flight.protocol = 1;
    if (change === 'private') a.privateKey = (await createOffer()).privateKey;
    await assert.rejects(() => completeOffer(a, flight, targetRoom));
  }
});
test('automatic ready proofs are bound to the room and participant role', async () => {
  const a = await createOffer(); const b = await acceptOffer(a.publicKey, a.pin, room);
  const value = await completeOffer(a, b.flight, room);
  const proof = await makeProof(value, room, 'a');
  await checkProof(b, room, 'a', proof);
  await assert.rejects(() => checkProof(b, room, 'b', proof));
  await assert.rejects(() => checkProof(b, 'c'.repeat(32), 'a', proof));
  await assert.rejects(() => checkProof(b, room, 'a', flip(proof)));
  await assert.rejects(() => checkProof(b, room, 'a', 'bad'));
});
test('fresh invitations produce unrelated secrets; stale version and secret-bearing links are rejected', async () => {
  const a = await createOffer(); const c = await createOffer();
  const b = await acceptOffer(a.publicKey, a.pin, room);
  const d = await acceptOffer(c.publicKey, c.pin, room);
  assert.notEqual(b.code, d.code);
  await assert.rejects(() => checkProof(d, room, 'b', b.flight.proofB));
  const token = randomBytes(32).toString('base64url');
  const malformed = (value) => '#invite=' + encode64(new TextEncoder().encode(JSON.stringify(value)));
  assert.throws(() => parseInvitation(malformed({ v: 1, room, token, key: token })));
  assert.throws(() => parseInvitation(malformed({ v: 2, room, token, pin: a.pin, key: token })));
  assert.throws(() => parseInvitation(malformed({ v: 2, room, token, pin: 'bad' })));
  assert.throws(() => parseInvitation('#invite=%%%'));
});
test('local browser bundle interoperates with the pinned upstream HPKE implementation', async () => {
  const a = await createOffer();
  const suite = new CipherSuite({ kem: new XWing(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
  const key = await suite.kem.deserializePublicKey(decode64(a.publicKey));
  const context = await suite.createSenderContext({ recipientPublicKey: key,
    info: new TextEncoder().encode(JSON.stringify(['1312chat', 2, 'X-Wing/HPKE-SHA256/AES256GCM', room])) });
  const raw = await context.export(new TextEncoder().encode('1312chat/v2/confirmation'), 32);
  const confirmation = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const proofB = await makeProof({ confirmation }, room, 'b');
  const value = await completeOffer(a, { protocol: 2, enc: encode64(context.enc), proofB }, room);
  await checkProof({ confirmation }, room, 'a', await makeProof(value, room, 'a'));
});

test('number gate commitments match only for the same room, round, list and chosen number', async () => {
  const a = await createOffer(); const b = await acceptOffer(a.publicKey, a.pin, room);
  const ka = await completeOffer(a, b.flight, room);
  const gate = { round: 'a'.repeat(32), numbers: [1, 17, 42, 86, 99], selected: false, peerSelected: false, unlocked: false, commit: null, mismatches: 0 };
  const token = await numberCommit(ka, room, gate, 42);
  assert.equal(token, await numberCommit(b, room, gate, 42));
  assert.notEqual(token, await numberCommit(b, room, gate, 99));
  assert.notEqual(token, await numberCommit(b, 'b'.repeat(32), gate, 42));
  assert.notEqual(token, await numberCommit(b, room, { ...gate, round: 'c'.repeat(32) }, 42));
  assert.notEqual(token, await numberCommit(b, room, { ...gate, numbers: [42, 17, 1, 86, 99] }, 42));
  await assert.rejects(() => numberCommit(b, room, gate, 2));
  await assert.rejects(() => numberCommit(b, room, gate, 0));
  await assert.rejects(() => numberCommit(b, room, gate, 100));
  assert.throws(() => validateGate({ ...gate, numbers: [1, 1, 2, 3, 4] }));
  assert.throws(() => validateGate({ ...gate, numbers: [0, 1, 2, 3, 100] }));
  assert.throws(() => validateGate({ ...gate, numbers: [1, 2, 3, 4] }));
  assert.throws(() => validateGate({ ...gate, unlocked: true }));
});
