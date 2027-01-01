import { decode64, decryptMessage, encode64, encryptMessage, importKey } from './crypto.js';
import { dateLocale, setText } from './i18n.js';
import { createFilm } from './film.js';

const $ = id => document.getElementById(id);
const status = $('status');
const create = $('create');
const read = $('read');
const open = $('open');
const retry = $('retry');
const revealed = $('revealed');
const startOver = $('start-over');
const cryptoContext = '1time';
const recipient = 'reader';
const copyTexts = {
  'message-link': { again: '1-Time-Link erneut kopieren', copied: '1-Time-Link kopiert.' },
  'destroy-link': { again: 'Zerstörungslink erneut kopieren', copied: 'Zerstörungslink kopiert.' },
};
let leaving = false;
let copyReporting;
let toastTimer;
let linkCopied = false;

function showStatus(message, { error = false, toast = false } = {}) {
  clearTimeout(toastTimer);
  // Keep the text while a confirmation fades out.
  if (message) {
    setText(status, message);
    status.className = `notice${error ? ' error' : ''}${toast ? ' toast' : ''}`;
  }
  status.hidden = !message;
  if (toast) toastTimer = setTimeout(() => { status.hidden = true; }, 3_000);
}

async function request(action, body, token) {
  let response;
  try {
    response = await fetch(`/api/1time/${action}`, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Der Server ist gerade nicht erreichbar. Bitte versuche es erneut.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Die Anfrage ist fehlgeschlagen. Bitte versuche es erneut.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function link(fragment) {
  const url = new URL('/1time', location.origin);
  url.hash = fragment;
  return url.href;
}

create.addEventListener('submit', async event => {
  event.preventDefault();
  const text = $('text');
  const button = create.querySelector('button');
  if (!text.value.trim()) {
    showStatus('Bitte gib eine Nachricht ein.', { error: true });
    text.focus();
    return;
  }
  const ttl = $('ttl');
  const ttlMinutes = Number(ttl.value);
  button.disabled = text.readOnly = ttl.disabled = true;
  showStatus('');
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  try {
    const key = await importKey(rawKey);
    const packet = await encryptMessage(key, cryptoContext, recipient, text.value);
    const result = await request('create', { ...packet, ttlMinutes });
    $('message-link').value = link(`read.${result.id}.${result.readToken}.${encode64(rawKey)}`);
    $('destroy-link').value = link(`destroy.${result.id}.${result.destroyToken}`);
    if (result.reportCopies) copyReporting = { id: result.id, token: result.destroyToken };
    const expiry = new Date(result.expiresAt);
    $('expiry').dateTime = expiry.toISOString();
    setText($('expiry'), () => new Intl.DateTimeFormat(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(expiry));
    create.reset();
    create.hidden = true;
    $('links').hidden = $('create-another').hidden = false;
    $('links-title').focus();
  } catch (error) {
    showStatus(error.message, { error: true });
  } finally {
    rawKey.fill(0);
    button.disabled = text.readOnly = ttl.disabled = false;
  }
});

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const input = $(button.dataset.copy);
    const { again, copied } = copyTexts[input.id];
    try {
      await navigator.clipboard.writeText(input.value);
      input.hidden = true;
      if (input.id === 'message-link') linkCopied = true;
      setText(button.querySelector('span'), again);
      showStatus(copied, { toast: true });
      if (copyReporting) {
        const { id, token } = copyReporting;
        const linkType = input.id === 'message-link' ? 'read' : 'destroy';
        request('copy', { id, link: linkType }, token).catch(() => {});
      }
    } catch {
      input.hidden = false;
      input.focus();
      input.select();
      input.addEventListener('copy', () => { if (input.id === 'message-link') linkCopied = true; }, { once: true });
      showStatus('Der Link ist markiert. Du kannst ihn manuell kopieren.');
    }
  });
}

function showFinal(message, { error = false, clean = false } = {}) {
  read.hidden = true;
  startOver.hidden = false;
  $('done').hidden = !clean;
  if (clean) {
    showStatus('');
    setText($('done-message'), message);
    $('done-message').focus();
  } else showStatus(message, { error });
}

function showState(state, destroying = false) {
  if (state === 'destroyed') {
    showFinal(destroying ? 'Die 1-Time-Message wurde zerstört.' : 'Dein Gesprächspartner hat die 1-Time-Message bereits zerstört.', { clean: destroying });
  } else {
    showFinal('Die 1-Time-Message wurde bereits geöffnet.');
  }
}

function useLink(id, token, keyText) {
  const destroying = !keyText;
  const check = async () => {
    retry.hidden = true;
    showStatus(destroying ? 'Nachricht wird zerstört …' : 'Nachricht wird gesucht …');
    try {
      const { state } = await request(destroying ? 'destroy' : 'status', { id }, token);
      if (state === 'available' && !destroying) {
        showStatus('');
        read.hidden = false;
      } else {
        showState(state, destroying);
      }
    } catch (error) {
      if (error.status === 410) showFinal(error.message, { error: true });
      else {
        showStatus(error.message, { error: true });
        retry.hidden = false;
      }
    }
  };
  retry.addEventListener('click', check);
  open.addEventListener('click', async () => {
    open.disabled = true;
    showStatus('Nachricht wird geöffnet …');
    try {
      const rawKey = decode64(keyText);
      let key;
      try { key = await importKey(rawKey); }
      finally { rawKey.fill(0); }
      const { state, packet } = await request('open', { id }, token);
      if (!packet) {
        showState(state);
        return;
      }
      read.hidden = true;
      try {
        const message = await decryptMessage(key, cryptoContext, recipient, packet);
        if (leaving) return;
        $('message-text').textContent = message;
        showStatus('');
        revealed.hidden = false;
        $('revealed-title').focus();
      } catch {
        showFinal('Die Nachricht konnte nicht entschlüsselt werden.', { error: true });
      }
    } catch (error) {
      if (error.status === 410) showFinal(error.message, { error: true });
      else showStatus(error.message, { error: true });
    } finally {
      open.disabled = false;
    }
  });
  check();
}

function clearRevealed() {
  $('message-text').textContent = '';
  revealed.hidden = true;
}

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
}
function openDialog(dialog) {
  dialog.showModal();
  // Native dialogs focus their first control; leave selection to the user.
  document.activeElement.blur();
}
const film = createFilm($('info'));
$('show-info').addEventListener('click', () => {
  film.show();
  openDialog($('info'));
});
$('info').addEventListener('close', () => film.pause());
$('close-page').addEventListener('click', event => {
  if (!revealed.hidden) {
    event.preventDefault();
    clearRevealed();
    showFinal('Nachricht geschlossen. Sie wurde vom Server und aus diesem Tab entfernt.', { clean: true });
  } else if (!$('links').hidden && !linkCopied) {
    event.preventDefault();
    openDialog($('leave'));
  }
});
window.addEventListener('hashchange', () => location.reload());
window.addEventListener('pagehide', () => {
  leaving = true;
  clearRevealed();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});

const readLink = /^#read\.([a-f0-9]{32})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{42}[AEIMQUYcgkosw048])$/.exec(location.hash);
const destroyLink = /^#destroy\.([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(location.hash);
if (destroyLink) useLink(...destroyLink.slice(1));
else if (!crypto.subtle) showFinal('Öffne diese Seite über HTTPS oder lokal, um Nachrichten zu verschlüsseln.', { error: true });
else if (readLink) useLink(...readLink.slice(1));
else if (location.hash) showFinal('Der Link ist ungültig oder unvollständig.', { error: true });
else create.hidden = false;
