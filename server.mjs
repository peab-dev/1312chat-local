import http from 'node:http';
import https from 'node:https';
import { createReadStream, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ONE_TIME_TTLS = new Set([5, 15, 60, 240, 720, 1440, 10080]);
const packetBytes = 16400;
const protocol = 2;
const validEncoding = (value, size) => typeof value === 'string' && value.length === Math.ceil(size * 4 / 3)
  && /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').length === size
  && Buffer.from(value, 'base64url').toString('base64url') === value;
const secret = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest();
const matches = (value, hash) => typeof value === 'string' && TOKEN.test(value) && hash && timingSafeEqual(digest(value), hash);
function newNumberGate(mismatches = 0) {
  const numbers = new Set();
  while (numbers.size < 5) numbers.add(randomInt(1, 100));
  return { round: randomBytes(16).toString('hex'), numbers: [...numbers], picks: { a: null, b: null }, unlocked: false, mismatches };
}
const gateView = (gate, role) => ({ round: gate.round, numbers: gate.numbers, selected: gate.picks[role] !== null,
  peerSelected: gate.picks[role === 'a' ? 'b' : 'a'] !== null, unlocked: gate.unlocked,
  commit: gate.unlocked ? gate.picks[role] : null, mismatches: gate.mismatches });
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/1time', ['one-time.html', 'text/html; charset=utf-8']],
  ['/1time/', ['one-time.html', 'text/html; charset=utf-8']],
  ['/one-time.js', ['one-time.js', 'text/javascript; charset=utf-8']],
  ['/one-time.css', ['one-time.css', 'text/css; charset=utf-8']],
  ['/i18n.js', ['i18n.js', 'text/javascript; charset=utf-8']],
  ['/en.js', ['en.js', 'text/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/crypto.js', ['crypto.js', 'text/javascript; charset=utf-8']],
  ['/handshake.js', ['handshake.js', 'text/javascript; charset=utf-8']],
  ['/gate.js', ['gate.js', 'text/javascript; charset=utf-8']],
  ['/vendor/hpke.js', ['vendor/hpke.js', 'text/javascript; charset=utf-8']],
  ['/vendor/hpke.js.LEGAL.txt', ['vendor/hpke.js.LEGAL.txt', 'text/plain; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/logo.png', ['logo.png', 'image/png']],
  ['/film.js', ['film.js', 'text/javascript; charset=utf-8']],
  ...['', '-en'].flatMap(suffix => [
    [`/vorschau${suffix}.jpg`, [`vorschau${suffix}.jpg`, 'image/jpeg']],
    [`/erklaervideo${suffix}.mp4`, [`../docs/bilder/erklaervideo${suffix}.mp4`, 'video/mp4']],
  ]),
].map(([route, [file, type]]) => [route, { type, path: new URL(`./public/${file}`, import.meta.url) }]));

/** Streams a video, in parts when the player asks for them. */
async function sendVideo(req, res, { type, path }) {
  const { size } = await stat(path);
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '') || [];
  const partial = Boolean(first || last);
  const start = first ? Number(first) : last ? Math.max(0, size - Number(last)) : 0;
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
  res.writeHead(partial ? 206 : 200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  // Players drop connections while seeking; that is no error.
  await pipeline(createReadStream(path, { start, end }), res).catch(() => {});
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function readJSON(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 32_768) {
        chunks = [];
        reject(new HttpError(413, 'Die Anfrage ist zu groß.'));
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > 32_768) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Ungültige Anfrage.')); }
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new HttpError(400, 'Anfrage abgebrochen.')));
  });
}

/** All application state is intentionally confined to this process's memory. */
export function createApp({ origin, tls, now = Date.now, roomTTL = 3_600_000, onEvent = () => {} } = {}) {
  let sessionSequence = 0;
  let oneTimeSequence = 0;
  const activity = (event, reason, session) => {
    try { onEvent({ time: new Date(now()).toISOString(), event, ...(session ? { session } : {}), ...(reason ? { reason } : {}) }); } catch { /* Diagnostics must not interrupt a chat. */ }
  };
  if (origin) {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password) {
      throw new Error('APP_ORIGIN muss eine reine HTTP(S)-Adresse ohne abschließenden Schrägstrich sein.');
    }
    if (parsed.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
      throw new Error('Für Zugriffe außerhalb des Rechners ist HTTPS erforderlich.');
    }
  }
  const rooms = new Map();
  const oneTimeMessages = new Map();
  let storedBytes = 0;
  let creationTimes = [];
  let oneTimeCreationTimes = [];
  const burn = (packet) => {
    if (packet?.ciphertext) {
      storedBytes -= packet.ciphertext.length;
      packet.ciphertext.fill(0);
      delete packet.ciphertext;
      delete packet.iv;
    }
  };
  const destroy = (room, reason = 'ended') => {
    if (!rooms.has(room.id)) return;
    for (const packet of room.messages.values()) burn(packet);
    room.messages.clear();
    room.auth.a?.fill(0); room.auth.b?.fill(0); room.invite?.fill(0);
    rooms.delete(room.id);
    activity('conversation.ended', reason, room.sessionNumber);
  };
  const sweep = () => {
    const time = now();
    for (const room of rooms.values()) {
      if (time >= room.expiresAt) { destroy(room, 'expired'); continue; }
    }
    for (const [id, message] of oneTimeMessages) {
      if (time < message.expiresAt) continue;
      burn(message.packet);
      oneTimeMessages.delete(id);
      if (message.state === 'available') activity('one-time.expired', undefined, message.number);
    }
  };
  const oneTimeRequest = (path, body, credential, reply) => {
    if (path === '/api/1time/create') {
      if (typeof body.id !== 'string' || !UUID.test(body.id) || !validEncoding(body.iv, 12)
        || !validEncoding(body.ciphertext, packetBytes) || !ONE_TIME_TTLS.has(body.ttlMinutes)) {
        throw new HttpError(400, 'Ungültige Nachricht oder Gültigkeitsdauer.');
      }
      const time = now();
      oneTimeCreationTimes = oneTimeCreationTimes.filter(createdAt => time - createdAt < 60_000);
      if (oneTimeCreationTimes.length >= 30 || oneTimeMessages.size >= 4096
        || storedBytes + packetBytes > 64 * 1024 * 1024) {
        throw new HttpError(429, 'Zu viele Nachrichten. Bitte später erneut versuchen.');
      }
      oneTimeCreationTimes.push(time);
      const id = randomBytes(16).toString('hex');
      const readToken = secret();
      const destroyToken = secret();
      const expiresAt = time + body.ttlMinutes * 60_000;
      const number = ++oneTimeSequence;
      oneTimeMessages.set(id, {
        number,
        readHash: digest(readToken), destroyHash: digest(destroyToken), expiresAt, state: 'available',
        packet: { id: body.id, iv: body.iv, ciphertext: Buffer.from(body.ciphertext, 'base64url') },
      });
      storedBytes += packetBytes;
      activity('one-time.created', undefined, number);
      reply(201, { id, readToken, destroyToken, expiresAt, reportCopies: true });
      return;
    }
    const destroying = path === '/api/1time/destroy';
    const opening = path === '/api/1time/open';
    const checking = path === '/api/1time/status';
    const copying = path === '/api/1time/copy';
    if (!destroying && !opening && !checking && !copying) throw new HttpError(404, 'Nicht gefunden.');
    const message = oneTimeMessages.get(body.id);
    if (!message || !matches(credential, (destroying || copying) ? message.destroyHash : message.readHash)) {
      throw new HttpError(410, 'Der Link ist ungültig oder abgelaufen.');
    }
    if (copying) {
      const link = body.link;
      if (link !== 'read' && link !== 'destroy') throw new HttpError(400, 'Ungültiger Linktyp.');
      message.copiedLinks ??= new Set();
      if (!message.copiedLinks.has(link)) {
        message.copiedLinks.add(link);
        activity(link === 'read' ? 'one-time.read-link-copied' : 'one-time.destroy-link-copied', undefined, message.number);
      }
      reply(200, { recorded: true });
      return;
    }
    if (checking && !message.readLinkVisited) {
      message.readLinkVisited = true;
      activity('one-time.read-link-visited', undefined, message.number);
    }
    if (message.state !== 'available' || checking) {
      reply(200, { state: message.state });
      return;
    }
    // Consume synchronously before sending the response. A competing request only sees the final state.
    const { packet } = message;
    const response = opening
      ? { state: 'opened', packet: { id: packet.id, iv: packet.iv, ciphertext: packet.ciphertext.toString('base64url') } }
      : { state: 'destroyed' };
    message.state = response.state;
    burn(packet);
    delete message.packet;
    activity(opening ? 'one-time.opened' : 'one-time.destroyed', undefined, message.number);
    reply(200, response);
  };
  const timer = setInterval(sweep, 30_000).unref();
  const handler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
    const reply = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    try {
      const canonical = origin || `http://127.0.0.1:${req.socket.localPort}`;
      if (canonical.startsWith('https://')) res.setHeader('Strict-Transport-Security', 'max-age=86400');
      const expectedHost = new URL(canonical).host;
      // Lokale Diagnose-Tools (z. B. der Port-Manager) proben über den Loopback
      // und senden daher 127.0.0.1/localhost als Host. Diese neben der
      // kanonischen Adresse zulassen – die API bleibt durch die Origin-/
      // sec-fetch-Prüfung weiter unten geschützt, der Host-Check betrifft nur
      // die statischen Assets.
      const localPort = req.socket.localPort;
      const allowedHosts = new Set([
        expectedHost,
        `127.0.0.1:${localPort}`,
        `localhost:${localPort}`,
        `[::1]:${localPort}`,
      ]);
      if (!allowedHosts.has(req.headers.host)) throw new HttpError(403, 'Diese Serveradresse ist nicht freigegeben.');
      const path = req.url;
      if (req.method === 'GET' && assets.has(path)) {
        const asset = assets.get(path);
        if (/^\/(erklaervideo|vorschau)/.test(path)) {
          // The public videos and their start images are the only files a cache may keep.
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.removeHeader('Pragma');
          if (asset.type === 'video/mp4') { await sendVideo(req, res, asset); return; }
        }
        const content = await readFile(asset.path);
        res.writeHead(200, { 'Content-Type': asset.type }); res.end(content); return;
      }
      if (req.method !== 'POST' || !path?.startsWith('/api/')) throw new HttpError(404, 'Nicht gefunden.');
      if (req.headers.origin !== canonical || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        throw new HttpError(403, 'Die Anfrage stammt nicht aus dieser Anwendung.');
      }
      if (req.headers['content-type'] !== 'application/json') throw new HttpError(415, 'JSON erforderlich.');
      const body = await readJSON(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Ungültige Anfrage.');
      // Room mutations are synchronous after request validation.
      sweep();
      if (path.startsWith('/api/1time/')) {
        oneTimeRequest(path, body, req.headers.authorization?.replace(/^Bearer /, ''), reply);
        return;
      }
      if (path === '/api/rooms') {
        if (body.protocol !== protocol || !validEncoding(body.publicKey, 1216)) throw new HttpError(400, 'Dieser Server benötigt den neuen Schlüsselaustausch (Version 2).');
        creationTimes = creationTimes.filter((time) => now() - time < 60_000);
        if (creationTimes.length >= 20 || rooms.size >= 100) throw new HttpError(429, 'Zu viele Gespräche. Bitte später erneut versuchen.');
        creationTimes.push(now());
        const id = randomBytes(16).toString('hex');
        const token = secret(); const invitation = secret();
        const room = {
          id, sessionNumber: ++sessionSequence, auth: { a: digest(token), b: null }, invite: digest(invitation),
          publicKey: body.publicKey, handshake: null, ready: false, gate: newNumberGate(),
          joined: false, messages: new Map(), liveMessages: 0, revision: 0,
          lastSeen: { a: now(), b: null }, expiresAt: now() + roomTTL,
        };
        rooms.set(id, room);
        activity('conversation.started', undefined, room.sessionNumber);
        reply(201, { protocol, gateRequired: true, room: id, token, invitation, expiresAt: room.expiresAt }); return;
      }
      if (typeof body.room !== 'string' || !/^[a-f0-9]{32}$/.test(body.room)) throw new HttpError(400, 'Ungültiges Gespräch.');
      const room = rooms.get(body.room);
      if (!room) throw new HttpError(410, 'Dieses Gespräch ist beendet oder abgelaufen.');
      const credential = req.headers.authorization?.replace(/^Bearer /, '');
      if (path === '/api/invitation-opened') {
        if (!matches(credential, room.invite)) throw new HttpError(403, 'Die Einladung ist ungültig oder bereits verwendet.');
        if (!room.invitationOpened) {
          room.invitationOpened = true;
          activity('invitation.opened', undefined, room.sessionNumber);
        }
        reply(200, { recorded: true }); return;
      }
      if (path === '/api/prepare') {
        if (!matches(credential, room.invite)) throw new HttpError(403, 'Die Einladung ist ungültig oder bereits verwendet.');
        reply(200, { protocol, publicKey: room.publicKey }); return;
      }
      if (path === '/api/join') {
        if (!matches(credential, room.invite)) throw new HttpError(403, 'Die Einladung ist ungültig oder bereits verwendet.');
        if (body.protocol !== protocol || !validEncoding(body.enc, 1120) || !validEncoding(body.proofB, 32)) throw new HttpError(400, 'Ungültige Daten beim Schlüsselaustausch.');
        const token = secret();
        room.auth.b = digest(token); room.invite.fill(0); room.invite = null;
        room.joined = true; room.lastSeen.b = now();
        activity('invitation.accepted', undefined, room.sessionNumber);
        room.handshake = { protocol, enc: body.enc, proofB: body.proofB, proofA: null };
        reply(200, { protocol, token, expiresAt: room.expiresAt }); return;
      }
      const role = matches(credential, room.auth.a) ? 'a' : matches(credential, room.auth.b) ? 'b' : null;
      if (!role) throw new HttpError(403, 'Kein Zugriff auf dieses Gespräch.');
      const peer = role === 'a' ? 'b' : 'a';
      room.lastSeen[role] = now();
      if (path === '/api/invitation-copied') {
        if (role !== 'a' || room.joined) throw new HttpError(403, 'Die Einladung ist nicht mehr verfügbar.');
        if (!room.invitationCopied) {
          room.invitationCopied = true;
          activity('invitation.copied', undefined, room.sessionNumber);
        }
        reply(200, { recorded: true }); return;
      }
      if (path === '/api/status') {
        reply(200, { protocol, joined: room.joined, ready: room.ready, gate: gateView(room.gate, role), online: room.lastSeen[peer] !== null && now() - room.lastSeen[peer] < 15_000, revision: room.revision, count: room.messages.size, expiresAt: room.expiresAt }); return;
      }
      if (path === '/api/history') {
        // Tombstones deliberately contain no content, IV, time or date.
        const messages = body.revision === room.revision ? null : [...room.messages.values()].map((packet) => {
          const message = { id: packet.id, sender: packet.sender };
          if (packet.deleted) return { ...message, deleted: true };
          if (packet.hidden) return { ...message, hidden: true };
          return { ...message, iv: packet.iv, ciphertext: packet.ciphertext.toString('base64url') };
        });
        reply(200, { protocol, joined: room.joined, ready: room.ready, handshake: room.handshake, invited: Boolean(room.invitationOpened), gate: gateView(room.gate, role), online: room.lastSeen[peer] !== null && now() - room.lastSeen[peer] < 15_000, revision: room.revision, messages, expiresAt: room.expiresAt }); return;
      }
      if (path === '/api/ready') {
        if (role !== 'a') throw new HttpError(403, 'Diese Bestätigung ist für die erstellende Person vorgesehen.');
        if (!room.joined || !validEncoding(body.proofA, 32)) throw new HttpError(400, 'Ungültige Schlüsselbestätigung.');
        if (room.handshake.proofA && room.handshake.proofA !== body.proofA) throw new HttpError(409, 'Der Schlüsselaustausch ist bereits abgeschlossen.');
        room.handshake.proofA = body.proofA; room.ready = true;
        reply(200, { ready: true }); return;
      }
      if (path === '/api/send') {
        if (!room.joined) throw new HttpError(409, 'Die zweite Person ist noch nicht beigetreten.');
        if (!room.ready) throw new HttpError(409, 'Die Verbindung wird noch abgesichert.');
        if (!room.gate.unlocked) throw new HttpError(409, 'Wählt zuerst beide dieselbe vereinbarte Zahl.');
        if (typeof body.id !== 'string' || !UUID.test(body.id) || typeof body.iv !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(body.iv) || typeof body.ciphertext !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.ciphertext)) {
          throw new HttpError(400, 'Ungültige verschlüsselte Nachricht.');
        }
        const ciphertext = Buffer.from(body.ciphertext, 'base64url');
        if (ciphertext.length !== packetBytes || ciphertext.toString('base64url') !== body.ciphertext) throw new HttpError(400, 'Ungültige Nachrichtenlänge.');
        if (room.messages.has(body.id)) throw new HttpError(409, 'Diese Nachricht wurde bereits versendet.');
        if (room.messages.size >= 4096) throw new HttpError(429, 'Der Verlauf ist voll. Bitte ein neues Gespräch erstellen.');
        if (room.liveMessages >= 256) throw new HttpError(429, 'Der Verlauf enthält 256 Nachrichten. Bitte zuerst Nachrichten löschen.');
        if (storedBytes + ciphertext.length > 64 * 1024 * 1024) throw new HttpError(429, 'Der Serverspeicher ist voll. Bitte später erneut versuchen.');
        room.messages.set(body.id, { id: body.id, sender: role, iv: body.iv, ciphertext });
        room.liveMessages++; storedBytes += ciphertext.length; room.revision++;
        reply(201, { sent: true, id: body.id, revision: room.revision }); return;
      }
      if (path === '/api/gate') {
        if (!room.ready) throw new HttpError(409, 'Die Verbindung wird noch abgesichert.');
        if (typeof body.round !== 'string' || !/^[a-f0-9]{32}$/.test(body.round) || !validEncoding(body.commit, 32)) throw new HttpError(400, 'Ungültige Zahlenauswahl.');
        const gate = room.gate;
        if (body.round !== gate.round) throw new HttpError(409, 'Die Auswahl wurde erneuert. Bitte wählt eine der neuen Zahlen.');
        if (gate.picks[role] && gate.picks[role] !== body.commit) throw new HttpError(409, 'Du hast für diese Runde bereits gewählt.');
        gate.picks[role] = body.commit;
        if (gate.picks.a && gate.picks.b && !gate.unlocked) {
          if (timingSafeEqual(Buffer.from(gate.picks.a, 'base64url'), Buffer.from(gate.picks.b, 'base64url'))) {
            gate.unlocked = true;
            activity('numbers.matched', undefined, room.sessionNumber);
            activity('conversation.connected', undefined, room.sessionNumber);
          }
          else room.gate = newNumberGate(gate.mismatches + 1);
        }
        reply(200, { gate: gateView(room.gate, role) }); return;
      }
      if (path === '/api/visibility' || path === '/api/delete') {
        if (typeof body.id !== 'string' || !UUID.test(body.id)) throw new HttpError(400, 'Ungültige Nachricht.');
        const packet = room.messages.get(body.id);
        if (!packet) throw new HttpError(404, 'Nachricht nicht gefunden.');
        if (path === '/api/visibility') {
          if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'Ungültige Sichtbarkeit.');
          if (packet.deleted) throw new HttpError(409, 'Die Nachricht wurde bereits gelöscht.');
          if (Boolean(packet.hidden) !== body.hidden) {
            packet.hidden = body.hidden;
            room.revision++;
          }
          reply(200, { hidden: body.hidden, id: packet.id, revision: room.revision }); return;
        }
        // Both authenticated participants can delete either participant's messages.
        if (!packet.deleted) {
          burn(packet);
          delete packet.hidden;
          packet.deleted = true;
          room.liveMessages--; room.revision++;
        }
        reply(200, { deleted: true, id: packet.id, revision: room.revision }); return;
      }
      if (path === '/api/end') {
        destroy(room); reply(200, { ended: true }); return;
      }
      throw new HttpError(404, 'Nicht gefunden.');
    } catch (error) {
      if (!res.headersSent && !res.destroyed) {
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; object-src 'none'");
        reply(error.status || 500, error.status ? { error: error.message } : { error: 'Die Anfrage konnte nicht verarbeitet werden.' });
      }
    }
  };
  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxHeadersCount = 40;
  server.on('close', () => {
    clearInterval(timer);
    for (const room of rooms.values()) destroy(room, 'shutdown');
    for (const message of oneTimeMessages.values()) burn(message.packet);
    oneTimeMessages.clear();
  });
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 1312);
  const host = process.env.HOST || '127.0.0.1';
  const origin = process.env.APP_ORIGIN || `http://127.0.0.1:${port}`;
  const cert = process.env.TLS_CERT; const key = process.env.TLS_KEY;
  if (Boolean(cert) !== Boolean(key)) throw new Error('TLS_CERT und TLS_KEY müssen gemeinsam gesetzt werden.');
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !cert) throw new Error('Ein öffentliches Listen-Interface benötigt direktes TLS. Für einen lokalen HTTPS-Tunnel bei 127.0.0.1 bleiben.');
  if (cert && !origin.startsWith('https://')) throw new Error('Direktes TLS benötigt eine HTTPS-APP_ORIGIN.');
  const server = createApp({ origin, tls: cert ? { cert: readFileSync(cert), key: readFileSync(key) } : undefined,
    onEvent: record => console.log('@@1312CHAT_EVENT@@' + JSON.stringify(record)) });
  server.on('error', (error) => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} ist bereits belegt.` : 'Server konnte nicht gestartet werden. Konfiguration prüfen.'); process.exitCode = 1; });
  server.listen(port, host, () => console.log(`1312chat läuft unter ${origin}\nKeine Nachrichtenprotokolle. Beenden mit Ctrl+C.`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(); server.closeAllConnections(); });
}
