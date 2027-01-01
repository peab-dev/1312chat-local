import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import { createApp } from '../server.mjs';
import { importKey, encryptMessage, decryptMessage, fingerprint } from '../public/crypto.js';
import { PROTOCOL, createOffer, acceptOffer, completeOffer, makeProof, checkProof } from '../public/handshake.js';
import { numberCommit } from '../public/gate.js';

async function fixture(t, options = {}) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, body = {}, token, headers = {}) => {
    const response = await fetch(`${origin}/api/${path}`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  const create = async () => {
    const offer = await createOffer();
    const result = await request('rooms', { protocol: PROTOCOL, publicKey: offer.publicKey });
    assert.equal(result.status, 201);
    return { ...result.data, offer };
  };
  const pair = async ({ unlock = true } = {}) => {
    const a = await create();
    const kb = await acceptOffer(a.offer.publicKey, a.offer.pin, a.room);
    const b = (await request('join', { room: a.room, ...kb.flight }, a.invitation)).data;
    const ka = await completeOffer(a.offer, kb.flight, a.room);
    const proofA = await makeProof(ka, a.room, 'a');
    assert.equal((await request('ready', { room: a.room, proofA }, a.token)).status, 200);
    await checkProof(kb, a.room, 'a', proofA);
    if (unlock) {
      const gate = (await request('status', { room: a.room }, a.token)).data.gate;
      const commit = await numberCommit(ka, a.room, gate, gate.numbers[0]);
      await request('gate', { room: a.room, round: gate.round, commit }, a.token);
      const opened = await request('gate', { room: a.room, round: gate.round, commit: await numberCommit(kb, a.room, gate, gate.numbers[0]) }, b.token);
      assert.equal(opened.data.gate.unlocked, true);
    }
    return { a, b, room: a.room, ka, kb };
  };
  return { origin, request, create, pair };
}
const dummy = () => ({ id: randomUUID(), iv: randomBytes(12).toString('base64url'), ciphertext: randomBytes(16400).toString('base64url') });

test('one-time links keep read and destroy credentials separate and allow only one retrieval', async (t) => {
  const { origin, request } = await fixture(t);
  const key = await importKey(randomBytes(32));
  const packet = await encryptMessage(key, '1time', 'reader', 'Private Nachricht <b>mit Text</b>');
  const created = await request('1time/create', { ...packet, ttlMinutes: 60 });
  assert.equal(created.status, 201);
  const { id, readToken, destroyToken } = created.data;
  const page = await fetch(`${origin}/1time#read.${id}.${readToken}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.equal((await request('1time/open', { id }, destroyToken)).status, 410);
  assert.equal((await request('1time/destroy', { id }, readToken)).status, 410);
  assert.deepEqual((await request('1time/status', { id }, readToken)).data, { state: 'available' });
  const attempts = await Promise.all([request('1time/open', { id }, readToken), request('1time/open', { id }, readToken)]);
  assert.deepEqual(attempts.map(({ data }) => data.state), ['opened', 'opened']);
  const packets = attempts.flatMap(({ data }) => data.packet ? [data.packet] : []);
  assert.deepEqual(packets, [packet]);
  assert.equal(await decryptMessage(key, '1time', 'reader', packets[0]), 'Private Nachricht <b>mit Text</b>');
  assert.deepEqual((await request('1time/destroy', { id }, destroyToken)).data, { state: 'opened' });
});

test('destroyed one-time links report destruction until the selected expiry, without returning the content', async (t) => {
  let time = Date.now();
  const { request } = await fixture(t, { now: () => time });
  assert.equal((await request('1time/create', { ...dummy(), ttlMinutes: 0 })).status, 400);
  for (const ttlMinutes of [240, 720]) {
    const created = await request('1time/create', { ...dummy(), ttlMinutes });
    assert.equal(created.status, 201);
    assert.equal(created.data.expiresAt, time + ttlMinutes * 60_000);
  }
  const destroyed = await request('1time/create', { ...dummy(), ttlMinutes: 5 });
  const untouched = await request('1time/create', { ...dummy(), ttlMinutes: 5 });
  const { id, readToken, destroyToken, expiresAt } = destroyed.data;
  assert.equal(expiresAt, time + 300_000);
  assert.deepEqual((await request('1time/destroy', { id }, destroyToken)).data, { state: 'destroyed' });
  assert.deepEqual((await request('1time/destroy', { id }, destroyToken)).data, { state: 'destroyed' });
  time = expiresAt - 1;
  assert.deepEqual((await request('1time/status', { id }, readToken)).data, { state: 'destroyed' });
  assert.deepEqual((await request('1time/open', { id }, readToken)).data, { state: 'destroyed' });
  time = expiresAt;
  assert.equal((await request('1time/status', { id }, readToken)).status, 410);
  assert.equal((await request('1time/open', { id: untouched.data.id }, untouched.data.readToken)).status, 410);
});

test('one-time monitoring records authenticated lifecycle steps once and keeps credentials out of events', async (t) => {
  let time = Date.now();
  const events = [];
  const { request } = await fixture(t, { now: () => time, onEvent: event => events.push(event) });
  const packet = dummy();
  const { data: read } = await request('1time/create', { ...packet, ttlMinutes: 5 });
  const { data: destroyed } = await request('1time/create', { ...dummy(), ttlMinutes: 5 });
  const { data: expired } = await request('1time/create', { ...dummy(), ttlMinutes: 5 });
  assert.equal((await request('1time/copy', { id: read.id, link: 'read' }, read.readToken)).status, 410);
  assert.equal((await request('1time/copy', { id: read.id, link: 'unexpected' }, read.destroyToken)).status, 400);
  assert.equal((await request('1time/status', { id: read.id }, read.destroyToken)).status, 410);
  for (const link of ['read', 'destroy']) {
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.equal((await request('1time/copy', { id: read.id, link }, read.destroyToken)).status, 200);
    }
  }
  for (let attempt = 0; attempt < 2; attempt++) await request('1time/status', { id: read.id }, read.readToken);
  await Promise.all([1, 2].map(() => request('1time/open', { id: read.id }, read.readToken)));
  await Promise.all([1, 2].map(() => request('1time/destroy', { id: destroyed.id }, destroyed.destroyToken)));
  time += 300_000;
  assert.equal((await request('1time/status', { id: expired.id }, expired.readToken)).status, 410);
  assert.deepEqual(events.map(({ event, session }) => [event, session]), [
    ['one-time.created', 1], ['one-time.created', 2], ['one-time.created', 3],
    ['one-time.read-link-copied', 1], ['one-time.destroy-link-copied', 1], ['one-time.read-link-visited', 1],
    ['one-time.opened', 1], ['one-time.destroyed', 2], ['one-time.expired', 3],
  ]);
  for (const event of events) assert.deepEqual(Object.keys(event).sort(), ['event', 'session', 'time']);
  for (const secret of [read.id, read.readToken, read.destroyToken, packet.ciphertext]) {
    assert.ok(!JSON.stringify(events).includes(secret));
  }
});

test('lifecycle diagnostics report only fixed metadata and authenticate invitation-copy events', async (t) => {
  const events = [];
  const { create, request } = await fixture(t, { onEvent: event => events.push(event) });
  const a = await create();
  assert.deepEqual(events.map(e => e.event), ['conversation.started']);
  assert.equal((await request('invitation-copied', { room: a.room }, a.invitation)).status, 403);
  assert.equal(events.length, 1);
  assert.equal((await request('invitation-opened', { room: a.room }, a.token)).status, 403);
  assert.equal((await request('invitation-opened', { room: a.room }, a.invitation)).status, 200);
  await request('invitation-opened', { room: a.room }, a.invitation);
  assert.equal(events.filter(e => e.event === 'invitation.opened').length, 1);
  assert.equal((await request('invitation-copied', { room: a.room }, a.token)).status, 200);
  await request('invitation-copied', { room: a.room }, a.token);
  assert.deepEqual(events.map(e => e.event), ['conversation.started', 'invitation.opened', 'invitation.copied']);
  await request('end', { room: a.room }, a.token);
  await request('end', { room: a.room }, a.token);
  assert.deepEqual(events.map(e => e.event), ['conversation.started', 'invitation.opened', 'invitation.copied', 'conversation.ended']);
  for (const event of events) assert.deepEqual(Object.keys(event).sort(), event.reason ? ['event', 'reason', 'session', 'time'] : ['event', 'session', 'time']);
  const logged = JSON.stringify(events);
  for (const secret of [a.room, a.token, a.invitation, a.offer.publicKey]) assert.ok(!logged.includes(secret));
});

test('room expiration emits one end event and diagnostic failures cannot block chat creation', async (t) => {
  let time = Date.now();
  const events = [];
  const { create, request } = await fixture(t, { now: () => time, roomTTL: 1000, onEvent: event => events.push(event) });
  const a = await create();
  time += 1001;
  assert.equal((await request('status', { room: a.room }, a.token)).status, 410);
  assert.equal(events.at(-1).reason, 'expired');
  assert.equal(events.filter(e => e.event === 'conversation.ended').length, 1);
  const other = await fixture(t, { onEvent: () => { throw new Error('logger unavailable'); } });
  await other.create();
});

test('session numbers group accepted invitations, matched numbers and connected conversations', async (t) => {
  const events = [];
  const { pair, request, create } = await fixture(t, { onEvent: event => events.push(event) });
  const { a, room } = await pair();
  await request('end', { room }, a.token);
  assert.deepEqual(events.map(e => e.event), ['conversation.started', 'invitation.accepted', 'numbers.matched', 'conversation.connected', 'conversation.ended']);
  assert.ok(events.every(e => e.session === 1));
  await create();
  assert.equal(events.at(-1).session, 2);
});

test('native encryption round-trip, authenticated room/role/id and wrong key rejection', async () => {
  const bytes = randomBytes(32); const key = await importKey(bytes);
  const other = await importKey(randomBytes(32));
  const text = 'Hallo 👋\nGrüße aus Linz! <script>alert(1)</script>';
  const packet = await encryptMessage(key, 'room1', 'b', text);
  assert.equal(await decryptMessage(key, 'room1', 'b', packet), text);
  assert.equal(key.extractable, false);
  await assert.rejects(() => decryptMessage(other, 'room1', 'b', packet));
  await assert.rejects(() => decryptMessage(key, 'room2', 'b', packet));
  await assert.rejects(() => decryptMessage(key, 'room1', 'a', packet));
  await assert.rejects(() => decryptMessage(key, 'room1', 'b', { ...packet, id: randomUUID() }));
  const corrupted = { ...packet, ciphertext: (packet.ciphertext[0] === 'A' ? 'B' : 'A') + packet.ciphertext.slice(1) };
  await assert.rejects(() => decryptMessage(key, 'room1', 'b', corrupted));
  assert.equal(await fingerprint(bytes, 'room1'), await fingerprint(bytes, 'room1'));
});
test('fixed-size ciphertext, fresh nonce and character limit', async () => {
  const key = await importKey(randomBytes(32));
  const short = await encryptMessage(key, 'r', 'a', 'a');
  const long = await encryptMessage(key, 'r', 'a', '€'.repeat(4000));
  assert.equal(short.ciphertext.length, long.ciphertext.length);
  assert.notEqual(short.iv, long.iv);
  assert.equal((await decryptMessage(key, 'r', 'a', long)).length, 4000);
  await assert.rejects(() => encryptMessage(key, 'r', 'a', 'x'.repeat(4001)));
  await assert.rejects(() => encryptMessage(key, 'r', 'a', '  '));
});
test('invitation can be claimed once, even concurrently; invitation is not a session token', async (t) => {
  const { create, request } = await fixture(t);
  const a = await create();
  const value = await acceptOffer(a.offer.publicKey, a.offer.pin, a.room);
  const attempts = await Promise.all(Array.from({ length: 8 }, () => request('join', { room: a.room, ...value.flight }, a.invitation)));
  assert.equal(attempts.filter((r) => r.status === 200).length, 1);
  assert.equal(attempts.filter((r) => r.status === 403).length, 7);
  assert.equal((await request('status', { room: a.room }, a.invitation)).status, 403);
  assert.equal((await request('status', { room: a.room }, randomBytes(32).toString('base64url'))).status, 403);
});
test('history can be read repeatedly by both participants without plaintext on the server', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room, ka, kb } = await pair();
  const key = ka.keys.b;
  const packet = await encryptMessage(key, room, 'b', 'vertraulicher Testinhalt');
  assert.equal((await request('send', { room, ...packet }, a.token)).status, 201);
  for (const token of [a.token, b.token, a.token, b.token]) {
    const history = (await request('history', { room }, token)).data;
    assert.equal(history.messages.length, 1);
    assert.equal(history.messages[0].sender, 'a');
    assert.ok(!JSON.stringify(history).includes('vertraulicher'));
    assert.equal(await decryptMessage(kb.keys.b, room, 'b', history.messages[0]), 'vertraulicher Testinhalt');
    assert.equal((await request('history', { room, revision: history.revision }, token)).data.messages, null);
  }
  assert.equal((await request('send', { room, ...packet }, a.token)).status, 409);
  const answer = await encryptMessage(kb.keys.a, room, 'a', 'Antwort');
  await request('send', { room, ...answer }, b.token);
  const history = (await request('history', { room }, a.token)).data.messages;
  assert.deepEqual(history.map((m) => m.id), [packet.id, answer.id]);
  assert.equal(await decryptMessage(ka.keys.a, room, 'a', history[1]), 'Antwort');
  assert.equal((await request('open', { room }, b.token)).status, 404);
});
test('visibility is shared, authenticated and reversible until deletion', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room, ka } = await pair();
  const packet = await encryptMessage(ka.keys.b, room, 'b', 'Vertraulicher Inhalt');
  await request('send', { room, ...packet }, a.token);
  const mask = { room, id: packet.id, hidden: true };
  assert.equal((await request('visibility', mask, a.invitation)).status, 403);
  assert.equal((await request('visibility', { ...mask, hidden: 'true' }, a.token)).status, 400);
  const changes = await Promise.all([a.token, b.token].map(token => request('visibility', mask, token)));
  assert.ok(changes.every(({ status, data }) => status === 200 && data.revision === 2));
  for (const token of [a.token, b.token]) {
    const { data } = await request('history', { room, revision: 1 }, token);
    assert.deepEqual(data.messages, [{ id: packet.id, sender: 'a', hidden: true }]);
  }
  assert.equal((await request('visibility', { ...mask, hidden: false }, b.token)).data.revision, 3);
  const history = (await request('history', { room, revision: 2 }, a.token)).data;
  assert.equal(await decryptMessage(ka.keys.b, room, 'b', history.messages[0]), 'Vertraulicher Inhalt');
  await request('visibility', mask, a.token);
  await request('delete', mask, b.token);
  assert.equal((await request('visibility', { ...mask, hidden: false }, a.token)).status, 409);
  assert.deepEqual((await request('history', { room }, a.token)).data.messages, [{ id: packet.id, sender: 'a', deleted: true }]);
});
test('either participant can delete own and received messages; only content-free tombstones remain', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room } = await pair();
  const packets = [dummy(), dummy(), dummy(), dummy()];
  for (let i = 0; i < packets.length; i++) {
    await request('send', { room, ...packets[i] }, i % 2 === 0 ? a.token : b.token);
  }
  for (let i = 0; i < packets.length; i++) {
    // A deletes both directions, then B deletes both directions.
    assert.equal((await request('delete', { room, id: packets[i].id }, i < 2 ? a.token : b.token)).status, 200);
  }
  for (const token of [a.token, b.token]) {
    const history = (await request('history', { room }, token)).data;
    assert.equal(history.messages.length, 4);
    history.messages.forEach((message, index) => {
      assert.deepEqual(message, { id: packets[index].id, sender: index % 2 === 0 ? 'a' : 'b', deleted: true });
      assert.ok(!JSON.stringify(history).includes(packets[index].ciphertext));
      assert.ok(!JSON.stringify(history).includes(packets[index].iv));
    });
  }
  const revision = (await request('status', { room }, a.token)).data.revision;
  assert.equal((await request('delete', { room, id: packets[0].id }, a.token)).status, 200);
  assert.equal((await request('status', { room }, a.token)).data.revision, revision);
  assert.equal((await request('send', { room, ...packets[0] }, a.token)).status, 409);
});
test('concurrent deletions are idempotent and cannot resurrect a message', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room } = await pair();
  const packet = dummy();
  await request('send', { room, ...packet }, a.token);
  const deletes = await Promise.all(Array.from({ length: 12 }, (_, i) => request('delete', { room, id: packet.id }, i % 2 ? a.token : b.token)));
  assert.ok(deletes.every((r) => r.status === 200 && r.data.revision === 2));
  const reads = await Promise.all(Array.from({ length: 8 }, () => request('history', { room }, b.token)));
  assert.ok(reads.every((r) => r.data.messages[0].deleted && !r.data.messages[0].ciphertext));
});
test('room isolation blocks history and deletion by nonparticipants; ending invalidates both sides', async (t) => {
  const { pair, request } = await fixture(t);
  const one = await pair(); const two = await pair();
  const packet = dummy();
  await request('send', { room: one.room, ...packet }, one.a.token);
  assert.equal((await request('history', { room: one.room }, two.a.token)).status, 403);
  assert.equal((await request('delete', { room: one.room, id: packet.id }, two.a.token)).status, 403);
  assert.equal((await request('delete', { room: two.room, id: packet.id }, two.a.token)).status, 404);
  assert.equal((await request('delete', { room: one.room, id: packet.id }, one.a.invitation)).status, 403);
  assert.equal((await request('delete', { room: one.room, id: randomUUID() }, one.a.token)).status, 404);
  assert.equal((await request('end', { room: one.room }, one.b.token)).status, 200);
  assert.equal((await request('history', { room: one.room }, one.a.token)).status, 410);
  assert.equal((await request('status', { room: one.room }, one.b.token)).status, 410);
  assert.equal((await request('status', { room: two.room }, two.a.token)).status, 200);
});
test('messages survive reading and fifteen minutes; room expiration still removes history', async (t) => {
  let clock = 100_000;
  const { pair, request } = await fixture(t, { now: () => clock });
  const { a, b, room } = await pair();
  const packet = dummy();
  await request('send', { room, ...packet }, a.token);
  clock += 900_001;
  assert.equal((await request('history', { room }, b.token)).data.messages[0].ciphertext, packet.ciphertext);
  clock += 2_700_000;
  assert.equal((await request('history', { room }, a.token)).status, 410);
});
test('origin, host, content type, payload and response hardening', async (t) => {
  const { request, origin } = await fixture(t);
  assert.equal((await request('rooms', {}, undefined, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await request('rooms', {}, undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await request('rooms', {}, undefined, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await request('rooms', null)).status, 400);
  assert.equal((await request('rooms', { huge: 'a'.repeat(40_000) })).status, 413);
  const invalidHostStatus = await new Promise((resolve, reject) => {
    const request = http.get(origin, { headers: { Host: 'evil.example' } }, (response) => { response.resume(); resolve(response.statusCode); });
    request.on('error', reject);
  });
  assert.equal(invalidHostStatus, 403);
  const response = await fetch(origin);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
  // No page may be framed by another site, the start page included.
  for (const path of ['/', '/1time', '/server.mjs', '/app.js', '/api/rooms']) {
    const denied = await fetch(`${origin}${path}`);
    assert.ok(denied.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
    assert.equal(denied.headers.get('x-frame-options'), 'DENY');
  }
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(`${origin}/server.mjs`)).status, 404);
});
test('explainer videos are served in parts from fixed paths; only they may be cached', async (t) => {
  const { origin } = await fixture(t);
  const get = (path, range) => fetch(origin + path, { headers: range ? { Range: range } : {} });
  const whole = await get('/erklaervideo.mp4');
  const size = (await whole.arrayBuffer()).byteLength;
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(Number(whole.headers.get('content-length')), size);
  for (const [range, start, end] of [['bytes=0-1', 0, 1], ['bytes=100-', 100, size - 1], ['bytes=-10', size - 10, size - 1], [`bytes=5-${size * 2}`, 5, size - 1]]) {
    const part = await get('/erklaervideo.mp4', range);
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${end}/${size}`);
    assert.equal((await part.arrayBuffer()).byteLength, end - start + 1);
  }
  assert.equal((await get('/erklaervideo.mp4', `bytes=${size}-`)).status, 416);
  assert.equal((await get('/erklaervideo.jpg')).headers.get('content-type'), 'image/jpeg');
  assert.equal((await get('/erklaervideo.png')).status, 404);
});
test('production pages load no third-party scripts', async (t) => {
  const { origin } = await fixture(t, { origin: 'https://1312chat.org' });
  for (const path of ['/', '/1time']) {
    const page = await new Promise((resolve, reject) => {
      http.get(origin + path, { headers: { Host: '1312chat.org' } }, async (response) => {
        let body = '';
        for await (const chunk of response) body += chunk;
        resolve({ status: response.statusCode, policy: response.headers['content-security-policy'], body });
      }).on('error', reject);
    });
    assert.equal(page.status, 200);
    assert.ok(page.policy.includes("script-src 'self'; style-src 'self'; connect-src 'self';"));
    assert.doesNotMatch(page.body, /<script[^>]+src="(?!\/[^/])/);
  }
});
test('malformed ciphertext is rejected; deleting frees live history capacity without removing placeholders', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room } = await pair();
  assert.equal((await request('send', { room, ...dummy(), ciphertext: 'a' }, a.token)).status, 400);
  assert.equal((await request('send', { room, ...dummy(), id: null }, a.token)).status, 400);
  assert.equal((await request('delete', { room, id: null }, b.token)).status, 400);
  const first = dummy();
  await request('send', { room, ...first }, a.token);
  for (let i = 1; i < 256; i++) assert.equal((await request('send', { room, ...dummy() }, a.token)).status, 201);
  assert.equal((await request('send', { room, ...dummy() }, a.token)).status, 429);
  await request('delete', { room, id: first.id }, b.token);
  assert.equal((await request('send', { room, ...dummy() }, a.token)).status, 201);
  const history = (await request('history', { room }, b.token)).data.messages;
  assert.equal(history.length, 257);
  assert.deepEqual(history[0], { id: first.id, sender: 'a', deleted: true });
});
test('creation is rate limited and insecure public origins are rejected', async (t) => {
  const { request } = await fixture(t);
  const offer = await createOffer();
  const body = { protocol: PROTOCOL, publicKey: offer.publicKey };
  for (let i = 0; i < 20; i++) assert.equal((await request('rooms', body)).status, 201);
  assert.equal((await request('rooms', body)).status, 429);
  assert.throws(() => createApp({ origin: 'http://192.168.1.1:1312' }), /HTTPS/);
  assert.throws(() => createApp({ origin: 'https://chat.example/' }));
});

test('version 2 requires public key exchange and automatic confirmation before sending', async (t) => {
  const { request, create } = await fixture(t);
  assert.equal((await request('rooms', { protocol: 1 })).status, 400);
  assert.equal((await request('rooms', { protocol: 2, publicKey: 'bad' })).status, 400);
  const a = await create();
  assert.equal((await request('prepare', { room: a.room }, a.token)).status, 403);
  assert.equal((await request('prepare', { room: a.room }, a.invitation)).data.publicKey, a.offer.publicKey);
  assert.equal((await request('join', { room: a.room, protocol: 1 }, a.invitation)).status, 400);
  assert.equal((await request('send', { room: a.room, ...dummy() }, a.token)).status, 409);
  const value = await acceptOffer(a.offer.publicKey, a.offer.pin, a.room);
  const b = (await request('join', { room: a.room, ...value.flight }, a.invitation)).data;
  assert.equal((await request('send', { room: a.room, ...dummy() }, b.token)).status, 409);
  assert.equal((await request('prepare', { room: a.room }, a.invitation)).status, 403);
  const ka = await completeOffer(a.offer, value.flight, a.room);
  const proofA = await makeProof(ka, a.room, 'a');
  assert.equal((await request('ready', { room: a.room, proofA }, b.token)).status, 403);
  assert.equal((await request('ready', { room: a.room, proofA: 'bad' }, a.token)).status, 400);
  assert.equal((await request('ready', { room: a.room, proofA }, a.token)).status, 200);
  assert.equal((await request('ready', { room: a.room, proofA }, a.token)).status, 200);
  assert.equal((await request('ready', { room: a.room, proofA: randomBytes(32).toString('base64url') }, a.token)).status, 409);
  const history = (await request('history', { room: a.room }, b.token)).data;
  await checkProof(value, a.room, 'a', history.handshake.proofA);
  assert.equal(history.ready, true);
  assert.equal((await request('send', { room: a.room, ...dummy() }, b.token)).status, 409);
  const gate = history.gate;
  const commit = await numberCommit(ka, a.room, gate, gate.numbers[0]);
  await request('gate', { room: a.room, round: gate.round, commit }, a.token);
  await request('gate', { room: a.room, round: gate.round, commit }, b.token);
  assert.equal((await request('send', { room: a.room, ...dummy() }, b.token)).status, 201);
});

test('number gate blocks sending until both choose equally, keeps votes private, and renews after mismatch', async (t) => {
  const { pair, request, create } = await fixture(t);
  const waiting = await create();
  assert.equal((await request('gate', { room: waiting.room, round: 'a'.repeat(32), commit: randomBytes(32).toString('base64url') }, waiting.token)).status, 409);
  const { a, b, room, ka, kb } = await pair({ unlock: false });
  let gate = (await request('status', { room }, a.token)).data.gate;
  assert.equal(new Set(gate.numbers).size, 5);
  assert.ok(gate.numbers.every(n => Number.isInteger(n) && n >= 1 && n <= 99));
  for (const token of [a.token, b.token]) assert.equal((await request('send', { room, ...dummy() }, token)).status, 409);
  const first = await numberCommit(ka, room, gate, gate.numbers[0]);
  const different = await numberCommit(kb, room, gate, gate.numbers[1]);
  const aChoice = await request('gate', { room, round: gate.round, commit: first }, a.token);
  assert.equal(aChoice.data.gate.unlocked, false);
  assert.equal(aChoice.data.gate.commit, null);
  const peer = (await request('status', { room }, b.token)).data.gate;
  assert.equal(peer.selected, false); assert.equal(peer.peerSelected, true);
  assert.equal(peer.commit, null);
  assert.ok(!JSON.stringify(peer).includes(first));
  assert.equal((await request('gate', { room, round: gate.round, commit: different }, a.token)).status, 409);
  assert.equal((await request('send', { room, ...dummy() }, a.token)).status, 409);
  const mismatch = await request('gate', { room, round: gate.round, commit: different }, b.token);
  const oldRound = gate.round; gate = mismatch.data.gate;
  assert.equal(gate.unlocked, false); assert.equal(gate.mismatches, 1);
  assert.notEqual(gate.round, oldRound);
  assert.equal(gate.selected, false); assert.equal(gate.peerSelected, false);
  assert.equal((await request('gate', { room, round: oldRound, commit: first }, a.token)).status, 409);
  const commonA = await numberCommit(ka, room, gate, gate.numbers[2]);
  const commonB = await numberCommit(kb, room, gate, gate.numbers[2]);
  assert.equal(commonA, commonB);
  await request('gate', { room, round: gate.round, commit: commonA }, a.token);
  const matched = await request('gate', { room, round: gate.round, commit: commonB }, b.token);
  assert.equal(matched.data.gate.unlocked, true);
  assert.equal(matched.data.gate.commit, commonA);
  assert.equal((await request('send', { room, ...dummy() }, b.token)).status, 201);
  assert.equal((await request('gate', { room, round: gate.round, commit: different }, a.token)).status, 409);
  assert.equal((await request('status', { room }, a.token)).data.gate.unlocked, true);
});
test('number choices are authenticated, validated and idempotent under concurrent requests', async (t) => {
  const { pair, request } = await fixture(t);
  const { a, b, room, ka } = await pair({ unlock: false });
  const gate = (await request('status', { room }, a.token)).data.gate;
  const commit = await numberCommit(ka, room, gate, gate.numbers[0]);
  assert.equal((await request('gate', { room, round: gate.round, commit }, a.invitation)).status, 403);
  assert.equal((await request('gate', { room, round: gate.round, commit: 'bad' }, a.token)).status, 400);
  assert.equal((await request('gate', { room, round: 'bad', commit }, a.token)).status, 400);
  const attempts = await Promise.all(Array.from({ length: 8 }, () => request('gate', { room, round: gate.round, commit }, a.token)));
  assert.ok(attempts.every(r => r.status === 200 && !r.data.gate.unlocked));
  const opened = await Promise.all(Array.from({ length: 8 }, () => request('gate', { room, round: gate.round, commit }, b.token)));
  assert.ok(opened.every(r => r.status === 200 && r.data.gate.unlocked));
});
