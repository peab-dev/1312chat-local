import { encryptMessage, decryptMessage } from './crypto.js';
import { numberCommit, validateGate } from './gate.js';
import { dateLocale, formatNumber, localize, removeLabel, setLabel, setPlainText, setText } from './i18n.js';
import { createFilm } from './film.js';
import { PROTOCOL, HandshakeError, createOffer, acceptOffer, completeOffer, makeProof, checkProof, invitationFragment, parseInvitation } from './handshake.js';

const $ = (id) => document.getElementById(id);
const endCountdownSeconds = 6;
const endCountdownGraceMs = 500;
const motionEasing = 'cubic-bezier(.22,1,.36,1)';
const maskedMessage = '********';
const introFilm = createFilm($('intro-film'));
const infoFilm = createFilm($('room-info'));
const emojis = {
  faces: [
    ['😀', 'Grinsen'], ['😊', 'Lächeln'], ['😂', 'Lachtränen'], ['🤣', 'Vor Lachen rollen'], ['🥹', 'Gerührt'], ['😅', 'Erleichtert'],
    ['😉', 'Zwinkern'], ['😍', 'Herzaugen'], ['😘', 'Luftkuss'], ['🤔', 'Nachdenklich'], ['🙃', 'Kopfstand'], ['😎', 'Sonnenbrille'],
    ['😭', 'Weinen'], ['😮', 'Überrascht'], ['🙈', 'Affe mit bedeckten Augen'], ['🤫', 'Psst'], ['😴', 'Schlafen'], ['🥳', 'Feiern'],
  ],
  gestures: [
    ['👋', 'Winken'], ['👍', 'Daumen hoch'], ['👎', 'Daumen runter'], ['👏', 'Klatschen'], ['🙌', 'Hände hoch'], ['🙏', 'Gefaltete Hände'],
    ['✌️', 'Friedenszeichen'], ['🤞', 'Daumen drücken'], ['👌', 'OK-Zeichen'], ['🤝', 'Händedruck'], ['💪', 'Bizeps'], ['🫶', 'Herzhände'],
    ['🫂', 'Umarmung'], ['👀', 'Augen'], ['🤟', 'Ich liebe dich'], ['☝️', 'Zeigefinger nach oben'], ['🤙', 'Ruf mich an'], ['🫡', 'Salutieren'],
  ],
  hearts: [
    ['❤️', 'Rotes Herz'], ['🧡', 'Oranges Herz'], ['💛', 'Gelbes Herz'], ['💚', 'Grünes Herz'], ['💙', 'Blaues Herz'], ['💜', 'Violettes Herz'],
    ['🩷', 'Rosa Herz'], ['🖤', 'Schwarzes Herz'], ['🤍', 'Weißes Herz'], ['🤎', 'Braunes Herz'], ['💕', 'Zwei Herzen'], ['💔', 'Gebrochenes Herz'],
    ['💖', 'Funkelndes Herz'], ['💗', 'Wachsendes Herz'], ['💓', 'Schlagendes Herz'], ['💘', 'Herz mit Pfeil'], ['💝', 'Herz mit Schleife'], ['❤️‍🔥', 'Brennendes Herz'],
  ],
  symbols: [
    ['✨', 'Funkeln'], ['⭐', 'Stern'], ['🔥', 'Feuer'], ['🌈', 'Regenbogen'], ['☀️', 'Sonne'], ['🌙', 'Mond'],
    ['🎉', 'Konfetti'], ['🎂', 'Geburtstagstorte'], ['🎶', 'Musiknoten'], ['☕', 'Kaffee'], ['🌻', 'Sonnenblume'], ['🍀', 'Kleeblatt'],
    ['✅', 'Grünes Häkchen'], ['❌', 'Rotes Kreuz'], ['❓', 'Fragezeichen'], ['💯', 'Hundert Punkte'], ['🔒', 'Schloss'], ['🚀', 'Rakete'],
  ],
};
let session = null;
let invitation = null;
let pollTimer;
let polling = false;
let pollAgain = false;
let sending = false;
let starting = false;
let terminal = false;
let disconnected = false;
let clockTimer;
let deleteTarget;
let endTimer;
let endTarget;
let endDestination;
let noticeTimer;

function updateClock() {
  if (!session) return;
  const remaining = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
  $('clock-minutes').textContent = String(Math.floor(remaining / 60)).padStart(2, '0');
  $('clock-seconds').textContent = String(remaining % 60).padStart(2, '0');
  setLabel($('countdown'), 'aria-label', 'Raum schließt in {minutes} Minuten und {seconds} Sekunden', { minutes: Math.floor(remaining / 60), seconds: remaining % 60 });
}
function setConnection(text, state) {
  setText($('connection'), text);
  $('connection').dataset.state = state;
}
function openDialog(dialog) {
  dialog.showModal();
  // Native dialogs focus their first control; leave selection to the user.
  if (dialog.contains(document.activeElement)) document.activeElement.blur();
}
function closeInfo() {
  if ($('room-info').open) $('room-info').close();
  document.body.classList.remove('info-open');
}
function closeDelete() {
  deleteTarget = null;
  if ($('delete-dialog').open) $('delete-dialog').close();
}
function cancelEnd() {
  clearInterval(endTimer);
  endTimer = null; endTarget = null; endDestination = null;
  if ($('end-dialog').open) $('end-dialog').close();
  $('end-dialog').classList.remove('is-urgent');
}

function notice(message, error = false) {
  clearTimeout(noticeTimer);
  // Keep the text while a confirmation fades out.
  if (message) {
    setText($('notice'), message);
    $('notice').classList.toggle('error', error);
    $('notice').classList.toggle('toast', !error);
    if (!error) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 3_500);
  }
  $('notice').hidden = !message;
}
function updateSend() {
  const send = $('send');
  send.disabled = !session?.ready || !session.unlocked || sending || !$('message').value.trim();
  setText(send, sending ? 'Wird gesendet …' : 'Verschlüsselt senden');
}
function updateDraft() {
  setText($('character-count'), () => `${formatNumber($('message').value.length)} / ${formatNumber(4000)}`);
  updateSend();
}
function closeEmojiPicker() {
  $('emoji-picker').hidden = true;
  $('emoji-toggle').setAttribute('aria-expanded', 'false');
}
function showEmojiCategory(category) {
  const field = $('message');
  const remaining = field.maxLength - field.value.length + field.selectionEnd - field.selectionStart;
  for (const button of $('emoji-categories').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  $('emoji-grid').replaceChildren(...emojis[category].map(([emoji, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = emoji;
    setLabel(button, 'aria-label', label);
    setLabel(button, 'title', label);
    button.disabled = emoji.length > remaining;
    return button;
  }));
}
async function api(path, body, token, { keepalive = false } = {}) {
  const response = await fetch(`/api/${path}`, {
    method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', keepalive,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body), signal: keepalive ? undefined : AbortSignal.timeout(12_000),
  });
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || 'Die Anfrage ist fehlgeschlagen.'); error.status = response.status; throw error; }
  return data;
}
// The logo is centred outside a conversation and moves aside for the clock inside one.
function slideBrand(from) {
  const distance = from - $('home').getBoundingClientRect().left;
  if (Math.abs(distance) < 1 || !messageMotionAllowed()) return;
  $('home').animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], { duration: 420, easing: motionEasing });
}
function forget(message) {
  const brandLeft = $('home').getBoundingClientRect().left;
  clearInterval(pollTimer);
  clearInterval(clockTimer); closeInfo(); closeDelete(); cancelEnd(); closeEmojiPicker();
  $('room-clock').hidden = true; $('show-info').hidden = true;
  if (session) { session.offer = null; session.material = null; }
  session?.entries.clear(); session?.deleted.clear();
  session = null; invitation = null; sending = false;
  $('messages').replaceChildren(); $('number-choices').replaceChildren();
  $('message').value = ''; $('invitation').value = '';
  setText($('fingerprint'), ''); setText($('expiry'), '');
  $('room-details').hidden = true;
  $('fingerprint').hidden = true;
  $('comparison-instructions').hidden = true;
  updateDraft();
  $('conversation').hidden = true; $('welcome').hidden = false;
  document.body.classList.remove('is-invited', 'is-invalid');
  setText($('start-title'), 'Ein neues Gespräch');
  $('start-description').hidden = true;
  setText($('start-label'), 'Neuen Chat starten'); $('start').disabled = false;
  $('ended-icon').hidden = false;
  setText($('ended-message'), message);
  $('ended').hidden = false;
  document.body.classList.add('has-ended');
  terminal = false;
  notice('');
  slideBrand(brandLeft);
}
function invalidInvitation() {
  forget('Diese Einladung ist nicht mehr gültig.');
  $('ended-icon').hidden = true;
  document.body.classList.add('is-invalid');
}
function messageMotionAllowed() {
  return typeof Element.prototype.animate === 'function' && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function animateMessage(entry, target, frames, duration, id) {
  entry.motion?.cancel();
  entry.motion = target.animate(frames, { duration, easing: motionEasing, id });
}
function bubbleSize(node) {
  const { width, height } = node.getBoundingClientRect();
  return width && height ? { width, height } : null;
}
function emptyBubble(current, id, animate = false) {
  current.deleted.add(id);
  const entry = current.entries.get(id);
  if (!entry || entry.node.classList.contains('deleted')) return;
  if (deleteTarget?.current === current && deleteTarget.id === id) closeDelete();
  const { node } = entry;
  entry.motion?.cancel();
  const seen = entry.loaded || entry.hidden;
  const size = seen ? (entry.hidden ? entry.visibleSize : null) || bubbleSize(node) : null;
  const backgroundColor = animate && seen ? getComputedStyle(node).backgroundColor : null;
  if (size) {
    node.style.setProperty('--deleted-width', `${size.width}px`);
    node.style.setProperty('--deleted-height', `${size.height}px`);
  }
  node.classList.remove('is-masked');
  node.classList.add('deleted');
  setLabel(node, 'aria-label', 'Gelöschte Nachricht');
  node.replaceChildren();
  delete entry.content;
  delete entry.toggle;
  delete entry.visibleSize;
  entry.loaded = true;
  if (backgroundColor) {
    animateMessage(entry, node, [{ backgroundColor }, { backgroundColor: 'transparent' }], 260, 'message-delete');
  }
}
async function deleteMessage(current, id, button) {
  if (session !== current || current.deleted.has(id) || button.hasAttribute('aria-disabled')) return;
  button.setAttribute('aria-disabled', 'true');
  try {
    await api('delete', { room: current.room, id }, current.token);
    if (session !== current) return;
    emptyBubble(current, id, messageMotionAllowed() && !disconnected);
    notice('Nachricht für beide gelöscht.');
  } catch (error) {
    if (session !== current) return;
    button.removeAttribute('aria-disabled');
    notice(error.status ? error.message : 'Löschen noch nicht bestätigt. Der Verlauf wird erneut abgeglichen.', true);
  } finally { if (session === current) poll(); }
}
async function toggleMessage(current, id, entry) {
  const button = entry.toggle;
  if (session !== current || current.deleted.has(id) || button.hasAttribute('aria-disabled')) return;
  button.setAttribute('aria-disabled', 'true');
  try {
    await api('visibility', { room: current.room, id, hidden: !entry.hidden }, current.token);
  } catch (error) {
    if (session === current) notice(error.status ? error.message : 'Die Änderung wurde noch nicht bestätigt. Der Verlauf wird abgeglichen.', true);
  } finally {
    button.removeAttribute('aria-disabled');
    if (session === current) poll();
  }
}
function setMessageHidden(entry, hidden, animate = false) {
  if (entry.hidden === hidden) return;
  entry.hidden = hidden;
  if (hidden) {
    entry.motion?.cancel();
    if (entry.loaded) entry.visibleSize = bubbleSize(entry.node);
  }
  entry.node.classList.toggle('is-masked', hidden);
  const label = hidden ? 'Nachricht für beide einblenden' : 'Nachricht für beide ausblenden';
  setLabel(entry.toggle, 'aria-label', label);
  setLabel(entry.toggle, 'title', label);
  if (hidden) {
    setPlainText(entry.content, maskedMessage);
    setLabel(entry.content, 'aria-label', 'Ausgeblendete Nachricht');
    if (animate && entry.loaded) {
      const symbols = '01+·×#:';
      for (const frame of ['maskFirst', 'maskSecond', 'maskThird']) {
        entry.content.dataset[frame] = Array.from(maskedMessage, () => symbols[Math.floor(Math.random() * symbols.length)]).join('');
      }
    }
    entry.loaded = false;
  } else {
    removeLabel(entry.content, 'aria-label');
    for (const frame of ['maskFirst', 'maskSecond', 'maskThird']) delete entry.content.dataset[frame];
  }
}
async function renderHistory(current, packets, animate) {
  const list = $('messages');
  let follow = performance.now() < (current.followUntil || 0) || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  // Remove content before awaiting decryption of any visible messages.
  for (const packet of packets) {
    if (packet.deleted) emptyBubble(current, packet.id, animate);
    else if (packet.hidden && !current.deleted.has(packet.id)) {
      const entry = current.entries.get(packet.id);
      if (entry) setMessageHidden(entry, true, animate);
    }
  }
  for (const packet of packets) {
    if (session !== current) return;
    let entry = current.entries.get(packet.id);
    const arriving = !entry;
    const own = packet.sender === current.role;
    if (arriving) {
      const node = document.createElement('article');
      node.className = `message-bubble ${own ? 'own' : 'peer'}`;
      node.dataset.messageId = packet.id;
      entry = { node, loaded: false };
      current.entries.set(packet.id, entry);
      list.append(node);
      if (!packet.deleted && !current.deleted.has(packet.id)) {
        const id = packet.id;
        const content = document.createElement('p');
        content.className = 'message-text';
        const actions = $('message-actions').content.cloneNode(true);
        localize(actions);
        const button = actions.querySelector('.delete-message');
        entry.content = content;
        entry.toggle = actions.querySelector('.toggle-message');
        entry.toggle.addEventListener('click', () => toggleMessage(current, id, entry));
        button.addEventListener('click', () => {
          if (session !== current || current.deleted.has(id) || button.hasAttribute('aria-disabled')) return;
          deleteTarget = { current, id, button };
          openDialog($('delete-dialog'));
        });
        node.append(content, actions);
        setLabel(node, 'aria-label', own ? 'Deine Nachricht' : 'Empfangene Nachricht');
      }
    }
    if (packet.deleted || current.deleted.has(packet.id)) { emptyBubble(current, packet.id); continue; }
    if (packet.hidden) { setMessageHidden(entry, true); continue; }
    if (entry.loaded) continue;
    let text; let failed = false;
    try {
      const recipient = packet.sender === 'a' ? 'b' : 'a';
      text = await decryptMessage(current.material.keys[recipient], current.room, recipient, packet);
    } catch {
      failed = true;
    }
    if (session !== current) return;
    if (current.deleted.has(packet.id)) continue;
    const revealing = entry.hidden === true;
    setMessageHidden(entry, false);
    if (failed) setText(entry.content, 'Diese Nachricht konnte nicht entschlüsselt werden.');
    else setPlainText(entry.content, text);
    entry.loaded = true;
    if (animate && arriving) {
      animateMessage(entry, entry.node, [
        { opacity: 0, transform: `translate(${own ? 10 : -10}px, 10px) scale(.97)` },
        { opacity: 1, transform: 'none' },
      ], own ? 280 : 340, 'message-arrive');
      if (own) follow = true;
    } else if (animate && revealing) {
      animateMessage(entry, entry.content, [{ opacity: .2 }, { opacity: 1 }], 220, 'message-reveal');
    }
  }
  if (session !== current) return;
  $('history-empty').hidden = current.entries.size > 0;
  if (!follow || list.scrollHeight - list.scrollTop - list.clientHeight < 1) return;
  // A poll during the glide must not mistake it for someone reading further up.
  if (animate) current.followUntil = performance.now() + 600;
  list.scrollTo({ top: list.scrollHeight, behavior: animate ? 'smooth' : 'instant' });
}
function renderGate(current) {
  const gate = current.gate;
  const canChoose = current.ready && !current.failed && !current.choosing && !gate?.selected;
  const feedback = current.failed ? 'Beende diesen Raum und erstelle ein neues Gespräch.'
    : !current.ready ? '' : gate?.selected ? 'Du hast gewählt. Die andere Person ist jetzt dran.'
    : current.choosing ? 'Deine Auswahl wird übermittelt …'
    : gate?.mismatches > 0 ? 'Das waren unterschiedliche Zahlen. Wählt aus der neuen Liste.'
    : gate?.peerSelected ? 'Die andere Person hat bereits gewählt.' : '';
  $('number-gate').hidden = current.unlocked || (!current.ready && !current.failed);
  $('number-gate').classList.toggle('is-idle', !canChoose);
  const title = current.failed ? 'Verbindung fehlgeschlagen'
    : gate?.selected ? 'Warte auf die andere Person' : 'Gemeinsame Zahl wählen';
  setText($('number-title'), title);
  $('number-instructions').hidden = !canChoose;
  $('number-choices').hidden = current.failed;
  $('number-feedback').hidden = !feedback;
  setText($('number-status'), feedback);
  $('show-info').hidden = false;
  $('fingerprint').hidden = !current.ready;
  $('comparison-instructions').hidden = !current.ready;
  $('number-wait').hidden = current.failed || (!current.choosing && !gate?.selected);
  $('history-panel').hidden = false;
  $('chat-setup').hidden = current.unlocked;
  $('waiting-message').hidden = current.role === 'a' || current.ready || current.failed;
  $('history-empty').hidden = !current.unlocked || current.entries.size > 0;
  $('compose-panel').hidden = !current.unlocked;
  $('message').disabled = !current.unlocked;
  updateSend();
  if (!gate) return;
  const buttons = $('number-choices');
  if (buttons.dataset.round !== gate.round) {
    buttons.replaceChildren(); buttons.dataset.round = gate.round;
    for (const number of gate.numbers) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'number-choice';
      button.dataset.number = String(number); button.textContent = String(number);
      button.addEventListener('click', () => chooseNumber(current, number));
      buttons.append(button);
    }
  }
  for (const button of buttons.children) {
    const own = current.choice?.round === gate.round && current.choice.number === Number(button.dataset.number);
    button.setAttribute('aria-pressed', String(own));
    button.disabled = !current.ready || current.failed || current.choosing || gate.selected || (!!current.choice && !own);
  }
}
function applyGate(current, value) {
  const wasUnlocked = current.unlocked;
  const gate = validateGate(value);
  const previous = current.gate;
  if (previous && gate.mismatches < previous.mismatches) return;
  if (previous && previous.round === gate.round && JSON.stringify(previous.numbers) !== JSON.stringify(gate.numbers)) {
    throw new HandshakeError('Die Zahlenauswahl wurde unerwartet verändert.');
  }
  if (previous && previous.round !== gate.round) {
    if (current.unlocked || gate.mismatches <= previous.mismatches) throw new HandshakeError('Die Auswahlrunde wurde unerwartet verändert.');
    current.choice = null;
  }
  if (current.unlocked && !gate.unlocked) return; // An older response cannot relock an opened chat.
  if (gate.unlocked) {
    if (!current.ready || current.choice?.round !== gate.round || current.choice.commit !== gate.commit) {
      throw new HandshakeError('Die gemeinsame Zahl konnte nicht bestätigt werden.');
    }
    current.unlocked = true;
  }
  current.gate = gate;
  renderGate(current);
  if (!wasUnlocked && current.unlocked) {
    notice('');
  }
}
async function chooseNumber(current, number) {
  if (session !== current || !current.ready || current.unlocked || current.failed || current.choosing || current.gate?.selected) return;
  if (current.choice && current.choice.number !== number) return;
  const gate = current.gate;
  current.choosing = true; renderGate(current); notice('');
  try {
    const commit = await numberCommit(current.material, current.room, gate, number);
    if (session !== current || current.gate.round !== gate.round) return;
    current.choice = { round: gate.round, number, commit };
    const result = await api('gate', { room: current.room, round: gate.round, commit }, current.token);
    if (session !== current) return;
    applyGate(current, result.gate);
  } catch (error) {
    if (session !== current) return;
    if (error instanceof HandshakeError) {
      current.failed = true; current.ready = false; current.unlocked = false;
      current.material = null; current.offer = null;
    }
    notice(error.status || error instanceof HandshakeError ? error.message : 'Die Auswahl wurde noch nicht bestätigt. Du kannst dieselbe Zahl erneut anklicken.', true);
  } finally {
    current.choosing = false;
    if (session === current) { renderGate(current); poll(); }
  }
}
async function negotiate(current, status) {
  if (status.protocol !== PROTOCOL) throw new HandshakeError('Bitte den Server neu starten: Der Schlüsselaustausch benötigt Version 2.');
  if (!status.joined) return false;
  const flight = status.handshake;
  if (!flight || flight.protocol !== PROTOCOL) throw new HandshakeError('Die Daten zum Schlüsselaustausch fehlen.');
  if (current.role === 'a' && !current.material) {
    const value = await completeOffer(current.offer, flight, current.room);
    if (session !== current) return false;
    current.offer = null;
    current.material = value;
    current.flight = { enc: flight.enc, proofB: flight.proofB };
    current.proofA = await makeProof(value, current.room, 'a');
    if (session !== current) return false;
  }
  if (current.flight.enc !== flight.enc || current.flight.proofB !== flight.proofB) {
    throw new HandshakeError('Der Schlüsselaustausch wurde nachträglich verändert. Bitte ein neues Gespräch erstellen.');
  }
  if (current.role === 'a') {
    if (flight.proofA && flight.proofA !== current.proofA) throw new HandshakeError('Die Schlüsselbestätigung wurde verändert.');
    if (!status.ready || !flight.proofA) await api('ready', { room: current.room, proofA: current.proofA }, current.token);
    if (session !== current) return false;
  } else {
    if (!status.ready || !flight.proofA) return false;
    await checkProof(current.material, current.room, 'a', flight.proofA);
    if (session !== current) return false;
  }
  return true;
}
function completeStep(id, done = true) {
  $(id).classList.toggle('is-done', done);
  $(id).querySelector('.step-done').hidden = !done;
}
async function poll() {
  if (!session || terminal) return;
  if (polling) { pollAgain = true; return; }
  polling = true;
  const current = session;
  try {
    if (current.failed) {
      // Keep observing room closure, but never retry a failed cryptographic exchange.
      await api('status', { room: current.room }, current.token);
      return;
    }
    const status = await api('history', { room: current.room, revision: current.revision }, current.token);
    if (session !== current) return;
    current.ready = await negotiate(current, status);
    if (session !== current) return;
    if (current.role === 'a' && (status.invited || status.joined)) { completeStep('step-copy'); completeStep('step-send'); }
    if (status.joined) { $('invitation-panel').hidden = true; $('invitation').value = ''; }
    applyGate(current, status.gate);
    const matchingNumbers = current.ready && !current.unlocked && status.online;
    const connection = !status.joined ? 'Warte auf die andere Person' : !current.ready ? 'Verbindung wird abgesichert …' : !status.online ? 'Die andere Person ist gerade offline' : matchingNumbers ? 'Klickt auf die gleiche Zahl' : 'Ihr seid verbunden';
    setConnection(connection, !status.joined || !current.ready ? 'waiting' : !status.online ? 'offline' : matchingNumbers ? 'matching' : 'connected');
    if (current.ready) setText($('fingerprint'), current.material.code);
    if (current.ready && current.unlocked && status.messages && status.revision >= current.revision) {
      await renderHistory(current, status.messages, !disconnected && messageMotionAllowed());
      if (session !== current) return;
      current.revision = status.revision;
    }
    if (disconnected) { disconnected = false; notice('Verbindung wiederhergestellt. Der Verlauf wurde abgeglichen.'); }
  } catch (error) {
    if (session !== current) return;
    if (error instanceof HandshakeError) {
      current.failed = true; current.ready = false; current.unlocked = false; current.offer = null; current.material = null;
      closeDelete(); current.entries.clear(); $('messages').replaceChildren();
      setText($('fingerprint'), ''); $('send').disabled = true;
      renderGate(current);
      setConnection('Schlüsselaustausch abgebrochen', 'offline');
      notice(error.message, true);
    } else if (error.status === 410 || error.status === 403) forget('Das Gespräch wurde beendet. Der Verlauf wurde vom Server und aus diesem Tab entfernt.');
    else { disconnected = true; setConnection('Verbindung unterbrochen', 'offline'); notice('Der Server ist gerade nicht erreichbar. Löschungen der anderen Seite werden nach Wiederherstellung der Verbindung übernommen.', true); }
  } finally {
    polling = false;
    if (pollAgain) { pollAgain = false; if (session) poll(); }
  }
}
async function enterConversation(value) {
  const main = document.querySelector('main');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !main.animate) {
    activate(value);
    return;
  }
  const outgoing = main.animate([
    { opacity: 1, transform: 'translateY(0)' },
    { opacity: 0, transform: 'translateY(-6px)' },
  ], { duration: 160, easing: 'ease-in', fill: 'forwards' });
  try { await outgoing.finished; } finally { outgoing.cancel(); }
  const brandLeft = $('home').getBoundingClientRect().left;
  activate(value);
  slideBrand(brandLeft);
  const incoming = main.animate([
    { opacity: 0, transform: 'translateY(10px)' },
    { opacity: 1, transform: 'translateY(0)' },
  ], { duration: 420, easing: motionEasing, fill: 'both' });
  try { await incoming.finished; } finally { incoming.cancel(); }
}

function activate(value) {
  session = { ...value, revision: -1, entries: new Map(), deleted: new Set(), ready: false, failed: false, unlocked: false, gate: null, choice: null, choosing: false };
  $('messages').replaceChildren(); $('history-empty').hidden = true;
  setText($('waiting-text'), value.role === 'a'
    ? 'Chat erfolgreich gestartet. Schließe diesen Tab nicht und warte hier, bis die andere Person online ist.'
    : 'Du bist im Chat. Schließe diesen Tab nicht. Die verschlüsselte Verbindung wird aufgebaut …');
  $('room-details').hidden = false;
  $('welcome').hidden = true; $('conversation').hidden = false;
  $('number-choices').replaceChildren(); $('number-choices').dataset.round = '';
  renderGate(session);
  setText($('fingerprint'), 'Wird automatisch ausgehandelt …');
  setText($('expiry'), () => new Intl.DateTimeFormat(dateLocale(), { hour: '2-digit', minute: '2-digit' }).format(value.expiresAt));
  setConnection(value.role === 'a' ? 'Warte auf die andere Person' : 'Verbindung wird abgesichert …', 'waiting');
  $('ended').hidden = true;
  document.body.classList.remove('has-ended', 'is-invalid');
  if (value.role === 'a') {
    $('invitation-panel').classList.remove('is-idle');
    completeStep('step-copy', false); completeStep('step-send', false);
    setText($('invite-description'), '');
    $('invite-description').classList.add('sr-only');
    $('invitation').hidden = true;
    setText($('copy-label'), 'Link kopieren');
  }
  $('room-clock').hidden = false;
  clearInterval(clockTimer); updateClock(); clockTimer = setInterval(updateClock, 250);
  poll(); pollTimer = setInterval(poll, 2_000);
}

let fragment = location.hash;
history.replaceState(null, '', location.pathname);
if (fragment) {
  try {
    invitation = parseInvitation(fragment);
    api('invitation-opened', { room: invitation.room }, invitation.token).catch(() => {});
    setText($('start-title'), 'Du wurdest zum Chatten eingeladen.');
    setText($('start-description'), 'Tritt dem Gespräch über diese einmalige Einladung bei.');
    $('start-description').hidden = false;
    setText($('start-label'), 'Gespräch beitreten');
    document.body.classList.add('is-invited');
  } catch {
    invalidInvitation();
  }
}
fragment = '';
if (!globalThis.crypto?.subtle || !globalThis.isSecureContext) {
  terminal = true; $('start').disabled = true;
  notice('Verschlüsselung ist hier nicht verfügbar. Öffne die Anwendung über HTTPS oder lokal über http://127.0.0.1:1312.', true);
}

// The video lies over the start page until someone closes it or starts writing.
function toggleIntroFilm(open) {
  if (open) introFilm.show(); else introFilm.pause();
  $('intro-film').hidden = !open;
  $('welcome').inert = open;
  document.body.classList.toggle('has-film', open);
}
if (!invitation && !terminal && !document.body.classList.contains('is-invalid')) toggleIntroFilm(true);
$('close-film').addEventListener('click', () => { toggleIntroFilm(false); $('start').focus({ preventScroll: true }); });
$('film-chat').addEventListener('click', () => { toggleIntroFilm(false); $('start').click(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('intro-film').hidden) $('close-film').click();
});
document.addEventListener('languagechanged', () => { if (!$('intro-film').hidden) introFilm.show(); });

$('start').addEventListener('click', async () => {
  if (starting || terminal) return;
  const label = invitation ? 'Gespräch beitreten' : 'Chat';
  starting = true; $('start').disabled = true; notice('');
  setText($('start-label'), invitation ? 'Verbindung wird aufgebaut …' : 'Gespräch wird erstellt …');
  try {
    if (invitation) {
      const prepared = await api('prepare', { room: invitation.room }, invitation.token);
      if (prepared.protocol !== PROTOCOL) throw new HandshakeError('Bitte den Server mit chatstart neu starten.');
      const value = await acceptOffer(prepared.publicKey, invitation.pin, invitation.room);
      const joined = await api('join', { room: invitation.room, ...value.flight }, invitation.token);
      if (joined.protocol !== PROTOCOL) throw new HandshakeError('Ungültige Serverversion.');
      const room = invitation.room;
      invitation = null; $('invitation-panel').hidden = true;
      await enterConversation({ room, token: joined.token, material: value, flight: value.flight, role: 'b', expiresAt: joined.expiresAt });
    } else {
      const offer = await createOffer();
      const created = await api('rooms', { protocol: PROTOCOL, publicKey: offer.publicKey });
      if (created.protocol !== PROTOCOL || created.gateRequired !== true) {
        await api('end', { room: created.room }, created.token).catch(() => {});
        throw new HandshakeError('Bitte den Server neu starten: Der Schlüsselaustausch benötigt Version 2.');
      }
      $('invitation').value = `${location.origin}/${invitationFragment(created.room, created.invitation, offer.pin)}`;
      $('invitation-panel').hidden = false;
      await enterConversation({ room: created.room, token: created.token, offer, material: null, role: 'a', expiresAt: created.expiresAt });
    }
  } catch (error) {
    if (invitation && (error.status === 403 || error.status === 410)) {
      invalidInvitation();
    } else {
      notice(error.message || 'Verbindung fehlgeschlagen. Bitte erneut versuchen.', true);
      if (invitation && error instanceof HandshakeError) { invitation = null; terminal = true; }
    }
  } finally { starting = false; setText($('start-label'), $('ended').hidden ? label : 'Neuen Chat starten'); $('start').disabled = terminal; }
});

$('copy').addEventListener('click', async () => {
  const current = session;
  try {
    await navigator.clipboard.writeText($('invitation').value);
    if (session !== current || $('invitation-panel').hidden) return;
    api('invitation-copied', { room: current.room }, current.token).catch(() => {});
    $('invitation-panel').classList.add('is-idle');
    completeStep('step-copy');
    setText($('invite-description'), 'Link kopiert.');
    $('invite-description').classList.add('sr-only');
    $('invitation').hidden = true;
    setText($('copy-label'), 'Erneut kopieren');
  } catch {
    if (session !== current || $('invitation-panel').hidden) return;
    setText($('invite-description'), 'Markiere und kopiere den Link im Feld und schick ihn an die andere Person.');
    $('invite-description').classList.remove('sr-only');
    $('invitation').hidden = false;
    $('invitation').focus();
    $('invitation').select();
  }
});
$('emoji-toggle').addEventListener('click', () => {
  if (!$('emoji-picker').hidden) { closeEmojiPicker(); return; }
  const selected = $('emoji-categories').querySelector('[aria-pressed="true"]');
  showEmojiCategory(selected.dataset.category);
  $('emoji-picker').hidden = false;
  $('emoji-toggle').setAttribute('aria-expanded', 'true');
  selected.focus({ preventScroll: true });
});
$('emoji-categories').addEventListener('click', event => {
  const category = event.target.closest('button')?.dataset.category;
  if (category) showEmojiCategory(category);
});
$('emoji-grid').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const field = $('message');
  field.setRangeText(button.textContent, field.selectionStart, field.selectionEnd, 'end');
  updateDraft();
  closeEmojiPicker();
  field.focus();
});
$('emoji-tools').addEventListener('keydown', event => {
  if ($('emoji-picker').hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeEmojiPicker();
    $('emoji-toggle').focus();
  } else if (event.key === 'ArrowDown' && $('emoji-categories').contains(event.target)) {
    event.preventDefault();
    $('emoji-grid').querySelector('button:not(:disabled)')?.focus();
  }
});
$('emoji-tools').addEventListener('focusout', event => {
  if (event.relatedTarget && !$('emoji-tools').contains(event.relatedTarget)) closeEmojiPicker();
});
document.addEventListener('click', event => {
  if (!$('emoji-picker').hidden && !$('emoji-tools').contains(event.target)) closeEmojiPicker();
});
// Keep the newest message in view when the writing field grows or a keyboard opens.
let atNewest = true;
$('messages').addEventListener('scroll', () => {
  const list = $('messages');
  atNewest = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
}, { passive: true });
new ResizeObserver(() => {
  if (atNewest) $('messages').scrollTop = $('messages').scrollHeight;
}).observe($('messages'));
$('message').addEventListener('input', updateDraft);
$('message').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
    || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat && !$('send').disabled) $('message-form').requestSubmit($('send'));
});
$('message-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!session || !session.ready || !session.unlocked || sending) return;
  const draft = $('message').value;
  if (!draft.trim()) return;
  sending = true; updateSend();
  if (messageMotionAllowed()) $('send').animate([
    { transform: 'scale(.96)' }, { transform: 'none' },
  ], { duration: 140, easing: 'ease-out', id: 'message-send' });
  const current = session;
  try {
    const recipient = current.role === 'a' ? 'b' : 'a';
    const packet = await encryptMessage(current.material.keys[recipient], current.room, recipient, draft);
    if (session !== current || !current.ready || !current.unlocked || current.failed) return;
    if ($('message').value === draft) $('message').value = '';
    updateDraft();
    await api('send', { room: current.room, ...packet }, current.token);
    if (session === current && !disconnected) notice('');
  } catch (error) {
    if (session === current) notice(error.status ? error.message : 'Senden nicht bestätigt. Die Nachricht könnte angekommen sein. Der Verlauf wird abgeglichen.', true);
  } finally { sending = false; if (session === current) { updateSend(); poll(); } }
});
async function endConversation(current, destination = null) {
  if (session !== current) return;
  $('end').disabled = true;
  try {
    await api('end', { room: current.room }, current.token);
    if (session === current) {
      forget('Das Gespräch wurde beendet. Der Verlauf wurde vom Server und aus diesem Tab entfernt.');
      if (destination) location.assign(destination);
    }
  } catch (error) {
    if (session !== current) return;
    if (error.status === 410) {
      forget('Das Gespräch wurde beendet. Der Verlauf wurde vom Server und aus diesem Tab entfernt.');
      if (destination) location.assign(destination);
    }
    else notice('Der Server hat das Beenden nicht bestätigt. Bitte erneut versuchen.', true);
  } finally { $('end').disabled = false; }
}
function requestEnd(destination = null) {
  if (!session || $('end-dialog').open || $('end').disabled) return;
  endTarget = session;
  endDestination = destination;
  const deadline = Date.now() + endCountdownSeconds * 1000 + endCountdownGraceMs;
  const countdown = $('end-countdown');
  setText(countdown, '{seconds} sek', { seconds: endCountdownSeconds });
  openDialog($('end-dialog'));
  endTimer = setInterval(() => {
    if (session !== endTarget) { cancelEnd(); return; }
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (seconds === 0) {
      const current = endTarget;
      const destination = endDestination;
      cancelEnd();
      endConversation(current, destination);
      return;
    }
    setText(countdown, '{seconds} sek', { seconds: Math.min(seconds, endCountdownSeconds) });
    $('end-dialog').classList.toggle('is-urgent', seconds <= 3);
  }, 100);
}
$('end').addEventListener('click', () => requestEnd());
$('home').addEventListener('click', (event) => {
  if (!session) return;
  event.preventDefault();
  requestEnd($('home').href);
});
$('cancel-end').addEventListener('click', cancelEnd);
$('confirm-end').addEventListener('click', () => {
  const current = endTarget;
  const destination = endDestination;
  cancelEnd();
  if (current) endConversation(current, destination);
});
$('end-dialog').addEventListener('cancel', (event) => { event.preventDefault(); cancelEnd(); });
$('end-dialog').addEventListener('close', () => {
  if (!$('end-dialog').open) { clearInterval(endTimer); endTimer = null; endTarget = null; endDestination = null; }
});
function openInfo() {
  if ($('room-info').open) return;
  $('general-comparison').hidden = !!session?.ready;
  if (session) $('room-info').querySelector('[value="chat"]').checked = true;
  infoFilm.show();
  openDialog($('room-info'));
  $('room-info').querySelector('.modal-content').scrollTop = 0;
  document.body.classList.add('info-open');
}
$('show-info').addEventListener('click', openInfo);
$('start-info').addEventListener('click', openInfo);
$('cancel-delete').addEventListener('click', closeDelete);
$('confirm-delete').addEventListener('click', () => {
  const target = deleteTarget;
  closeDelete();
  if (target) deleteMessage(target.current, target.id, target.button);
});
$('delete-dialog').addEventListener('close', () => {
  if (!$('delete-dialog').open) deleteTarget = null;
});
$('close-info').addEventListener('click', closeInfo);
$('room-info').addEventListener('close', () => {
  infoFilm.pause();
  document.body.classList.remove('info-open');
});
$('room-info').addEventListener('click', (event) => {
  if (event.target !== $('room-info')) return;
  const rect = $('room-info').getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeInfo();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateClock(); poll(); } });
window.addEventListener('pagehide', () => {
  const current = session;
  clearInterval(clockTimer); closeInfo(); closeDelete(); cancelEnd(); closeEmojiPicker();
  $('messages').replaceChildren(); $('message').value = ''; $('invitation').value = '';
  if (current) { current.offer = null; current.material = null; }
  current?.entries.clear(); current?.deleted.clear();
  session = null; invitation = null; clearInterval(pollTimer);
  if (current) api('end', { room: current.room }, current.token, { keepalive: true }).catch(() => {});
});
window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
// A second invitation opened in the same tab must initialize a fresh browser session.
window.addEventListener('hashchange', () => { if (location.hash) location.reload(); });
