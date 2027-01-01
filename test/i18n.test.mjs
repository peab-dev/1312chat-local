import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { en } from '../public/en.js';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// Reads the same in both languages, or is never translated.
const same = new Set(['1312', 'chat', 'Chat', '1-Time', 'Server', 'Smileys', 'Emojis', 'Enter', 'Open Source', 'DE', 'EN', 'Deutsch', 'English',
  'Safe so sicher wie ein 4-Augen-Gespräch.', 'Safe to say: as safe as a face-to-face talk.']);
const missing = texts => [...new Set(texts)].filter(text => /\p{L}/u.test(text) && !same.has(text) && !Object.hasOwn(en, text));

test('Jeder Text der Seiten hat eine englische Fassung', () => {
  for (const file of ['public/index.html', 'public/one-time.html']) {
    const html = read(file).replace(/<span class="splash-letter[^>]*>[^<]*<\/span>/g, '');
    const texts = html.replace(/<[^>]*>/g, '\n\0').split('\0').map(text => text.trim().replace(/\s+/g, ' '));
    const labels = [...html.matchAll(/ (?:aria-label|title|placeholder)="([^"]*)"/g)].map(match => match[1]);
    assert.ok(texts.length > 100);
    assert.deepEqual(missing([...texts, ...labels]), [], file);
  }
});

test('Jede Meldung der Skripte und des Servers hat eine englische Fassung', () => {
  const scripts = ['app', 'film', 'one-time', 'handshake', 'gate'].map(name => read(`public/${name}.js`));
  // Server texts outside HttpError go to the terminal, not to the browser.
  const answers = [...read('server.mjs').matchAll(/new HttpError\(\d+, '([^']*)'\)|error: '([^']*)'/g)].map(match => match[1] || match[2]);
  const emojis = [...scripts[0].matchAll(/\['[^']+', '([^']+)'\]/g)].map(match => match[1]);
  const sentences = scripts.flatMap(script => [...script.matchAll(/'([^'\n]*)'/g)].map(match => match[1]))
    .filter(text => /^\p{Lu}.*(?: |…)|[äöüß]/u.test(text) && !/^(?:Bearer|Content)/.test(text));
  assert.ok(answers.length > 30 && emojis.length === 72 && sentences.length > 60);
  assert.deepEqual(missing([...answers, ...emojis, ...sentences]), []);
});

test('Übersetzungen behalten ihre Platzhalter', () => {
  const names = text => (text.match(/\{\w+\}/g) || []).sort();
  for (const [german, english] of Object.entries(en)) {
    assert.ok(english.trim(), german);
    assert.deepEqual(names(english), names(german), german);
  }
});
