import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

const app = createApp();
await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${app.address().port}`;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const shots = new URL('../.runtime/', import.meta.url);
mkdirSync(shots, { recursive: true });
const errors = [];
const open = async (locale, viewport = { width: 1280, height: 900 }) => {
  const context = await browser.newContext({ locale, timezoneId: locale === 'de-AT' ? 'Europe/Vienna' : 'America/New_York', viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return page;
};
const shot = (page, name) => page.screenshot({ path: new URL(`sprache-${name}.png`, shots).pathname });
const pick = (page, language) => page.locator(`[data-language="${language}"]`).click();
// Visible text and labels that are still German although the page is set to English.
const german = page => page.evaluate(async () => {
  const { en } = await import('/en.js');
  const found = new Set();
  const check = text => { const key = text?.trim().replace(/\s+/g, ' '); if (key && Object.hasOwn(en, key) && en[key] !== key) found.add(key); };
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest('noscript, .message-text, #message-text')) continue;
    if (node.nodeType === 3) check(node.data);
    else for (const name of ['aria-label', 'title', 'placeholder']) check(node.getAttribute(name));
  }
  return [...found];
});
// Header parts may neither overlap nor leave the screen.
const assertHeader = async (page, name) => {
  const problem = await page.evaluate(() => {
    const boxes = ['#home, .brand', '.languages', '#countdown'].map(selector => document.querySelector(selector)?.getBoundingClientRect()).filter(box => box?.width);
    boxes.sort((a, b) => a.left - b.left);
    if (document.documentElement.scrollWidth > innerWidth) return 'Seite ist breiter als der Bildschirm';
    return boxes.some((box, i) => box.left < 0 || box.right > innerWidth || (i && box.left < boxes[i - 1].right)) ? JSON.stringify(boxes) : '';
  });
  assert.equal(problem, '', name);
};
try {
  // The region decides until someone chooses; nothing is stored before that.
  const a = await open('en-US', { width: 390, height: 844 });
  await a.goto(origin);
  await a.getByRole('button', { name: 'Watch the video: How it works' }).waitFor();
  const introSource = () => a.locator('#intro-film video').evaluate(el => [new URL(el.src).pathname, new URL(el.poster).pathname]);
  assert.deepEqual(await introSource(), ['/erklaervideo-en.mp4', '/vorschau-en.jpg']);
  await shot(a, 'film-en');
  await pick(a, 'de');
  await a.getByRole('button', { name: 'Video ansehen: Wie es funktioniert' }).waitFor();
  assert.deepEqual(await introSource(), ['/erklaervideo.mp4', '/vorschau.jpg']);
  await a.evaluate(() => localStorage.clear());
  await a.reload();
  await a.locator('#close-film').click();
  await a.getByRole('heading', { name: 'How do you want to write?' }).waitFor();
  assert.equal(await a.title(), '1312chat · A conversation for two');
  assert.equal(await a.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await a.evaluate(() => localStorage.length), 0);
  assert.deepEqual(await german(a), []);
  await shot(a, 'start-en');
  await pick(a, 'de');
  await a.getByRole('heading', { name: 'Wie willst du schreiben?' }).waitFor();
  assert.deepEqual(await a.evaluate(() => Object.entries(localStorage)), [['sprache', 'de']]);
  await a.reload();
  await a.locator('#close-film').click();
  await a.getByRole('heading', { name: 'Wie willst du schreiben?' }).waitFor();
  await pick(a, 'en');
  await a.getByRole('button', { name: 'Info', exact: true }).click();
  await shot(a, 'info-en');
  const info = (await a.locator('#room-info').evaluate(el => el.textContent)).replace(/\s+/g, ' ');
  assert.match(info, /such as IP addresses and times\. /);
  assert.match(info, /under the MIT License\. You can review it/);
  // The video follows the language, plays from the app's own server and stops with the dialog.
  const played = async (page, dialog, file) => {
    const video = page.locator(`${dialog} video`);
    assert.equal(new URL(await video.evaluate(el => el.src)).pathname, file);
    await video.evaluate(async el => { el.muted = true; await el.play(); });
    await page.waitForFunction(selector => document.querySelector(selector).currentTime > .3, `${dialog} video`);
    await video.evaluate(async el => { el.currentTime = 60; await new Promise(resolve => el.addEventListener('seeked', resolve, { once: true })); });
    assert.ok(await video.evaluate(el => el.duration > 90 && el.currentTime >= 60));
    await page.keyboard.press('Escape');
    await page.locator(dialog).waitFor({ state: 'hidden' });
    await page.waitForFunction(selector => document.querySelector(selector).paused, `${dialog} video`, { timeout: 2_000 });
  };
  await a.getByText('In detail, with text and animation', { exact: true }).click();
  await a.locator('#room-info .tabs').waitFor();
  await shot(a, 'info-offen-en');
  await played(a, '#room-info', '/erklaervideo-en.mp4');
  await pick(a, 'de');
  await a.getByRole('button', { name: 'Infos', exact: true }).click();
  await shot(a, 'info-de');
  await played(a, '#room-info', '/erklaervideo.mp4');
  await pick(a, 'en');

  // Two people, two languages, one chat. Switching keeps the conversation and everything people wrote.
  const b = await open('de-AT', { width: 390, height: 844 });
  await a.getByRole('button', { name: 'Chat', exact: true }).click();
  await a.waitForFunction(() => document.getElementById('invitation').value.includes('#invite='));
  await a.getByText('Invite someone', { exact: true }).waitFor();
  assert.deepEqual(await german(a), []);
  await assertHeader(a, 'Einladung');
  await b.goto(await a.locator('#invitation').inputValue());
  await b.getByRole('button', { name: 'Gespräch beitreten', exact: true }).waitFor();
  await pick(b, 'en');
  await b.getByRole('button', { name: 'Join the conversation', exact: true }).waitFor();
  await pick(b, 'de');
  await b.getByRole('button', { name: 'Gespräch beitreten', exact: true }).click();
  await a.locator('.number-choice:enabled').first().waitFor();
  const number = await a.locator('.number-choice').first().textContent();
  await a.locator(`[data-number="${number}"]`).click();
  await a.getByText('You have chosen. Now it is the other person’s turn.').waitFor();
  await pick(a, 'de');
  await a.getByText('Du hast gewählt. Die andere Person ist jetzt dran.').waitFor();
  await pick(a, 'en');
  await b.locator(`[data-number="${number}"]:enabled`).click();
  await a.getByText('You are connected').waitFor();
  await b.getByText('Ihr seid verbunden').waitFor();
  const written = ['Nachricht', 'Schließen'];
  for (const text of written) {
    await b.locator('#message').fill(text);
    await b.locator('#message').press('Enter');
    await a.locator('.message-text', { hasText: text }).waitFor();
  }
  await a.getByRole('button', { name: 'Hide message for both' }).first().click();
  await a.getByLabel('Hidden message').waitFor();
  await pick(a, 'de');
  await a.getByLabel('Ausgeblendete Nachricht').waitFor();
  await a.getByRole('button', { name: 'Nachricht für beide einblenden' }).click();
  await a.locator('.message-text', { hasText: 'Nachricht' }).waitFor();
  await pick(a, 'en');
  assert.deepEqual(await a.locator('.message-text').allTextContents(), written);
  assert.equal(await a.locator('.message-text[aria-label]').count(), 0);
  await a.locator('#message').fill('x'.repeat(1234));
  assert.equal(await a.locator('#character-count').textContent(), '1,234 / 4,000');
  await a.locator('#emoji-toggle').click();
  await a.getByRole('button', { name: 'Grinning' }).waitFor();
  assert.deepEqual(await german(a), []);
  await pick(a, 'de');
  assert.equal(await a.locator('#character-count').textContent(), '1.234 / 4.000');
  assert.equal(await a.locator('#message').inputValue(), 'x'.repeat(1234));
  await pick(a, 'en');
  await a.locator('#message').fill('');
  await shot(a, 'chat-en');
  for (const width of [320, 360, 390, 430, 620, 1280]) {
    for (const page of [a, b]) {
      await page.setViewportSize({ width, height: 800 });
      await assertHeader(page, `Chat bei ${width}px`);
    }
  }
  await shot(a, 'chat-breit-en');
  await a.locator('#end').click();
  assert.match(await a.locator('#end-countdown').textContent(), /^\d sec$/);
  await a.locator('#confirm-end').click();
  await a.getByText('The conversation has ended.', { exact: false }).waitFor();
  assert.deepEqual(await german(a), []);

  // 1-Time keeps the choice, and its links survive a switch.
  await a.locator('#start-one-time').click();
  await a.getByRole('heading', { name: '1-Time message', exact: true }).waitFor();
  await a.locator('#text').fill('Nachricht öffnen');
  await a.getByRole('button', { name: 'Send message' }).click();
  await a.getByText('Your 1-Time link is ready', { exact: true }).waitFor();
  const link = await a.locator('#message-link').inputValue();
  const english = await a.locator('#expiry').textContent();
  assert.deepEqual(await german(a), []);
  await shot(a, '1time-en');
  await a.getByRole('button', { name: 'Info', exact: true }).click();
  await shot(a, '1time-info-en');
  await played(a, '#info', '/erklaervideo-en.mp4');
  await pick(a, 'de');
  assert.notEqual(await a.locator('#expiry').textContent(), english);
  assert.equal(await a.locator('#message-link').inputValue(), link);
  await b.goto(link);
  await pick(b, 'en');
  await b.getByRole('button', { name: 'Open message' }).click();
  await b.locator('#revealed').waitFor();
  await pick(b, 'de');
  await pick(b, 'en');
  assert.equal(await b.locator('#message-text').textContent(), 'Nachricht öffnen');
  await b.reload();
  await b.getByText('The 1-Time message has already been opened.').waitFor();
  // Answers from the server are translated as well.
  await b.goto(`${origin}/1time#destroy.${'0'.repeat(32)}.${'A'.repeat(43)}`);
  await b.getByText('The link is invalid or has expired.').waitFor();
  for (const path of ['/', '/1time']) {
    for (const width of [320, 390, 1280]) {
      await b.setViewportSize({ width, height: 800 });
      await b.goto(origin + path);
      await assertHeader(b, `${path} bei ${width}px`);
    }
  }
  assert.deepEqual(errors, []);

  // The intro shows one tagline, in the right language.
  // German is the standard; a region elsewhere gets English, unless the browser itself is set to German.
  const [inEnglish, inGerman] = ['Safe to say: as safe as a face-to-face talk.', 'Safe so sicher wie ein 4-Augen-Gespräch.'];
  for (const [locale, timezoneId, tagline, name] of [
    ['en-GB', 'Europe/London', inEnglish, 'en'], ['de-DE', 'Europe/Berlin', inGerman, 'de'], ['en-US', 'Europe/Vienna', inGerman],
    ['de-AT', 'America/New_York', inGerman], ['fr-FR', 'Europe/Paris', inEnglish], ['en-US', 'UTC', inGerman],
  ]) {
    const context = await browser.newContext({ locale, timezoneId, viewport: { width: 320, height: 700 } });
    const page = await context.newPage();
    await page.goto(origin);
    assert.deepEqual(await page.locator('.splash-tagline p').evaluateAll(all => all.filter(el => getComputedStyle(el).display !== 'none').map(el => el.getAttribute('aria-label'))), [tagline]);
    assert.ok(await page.locator('.splash-tagline').evaluate(el => [...el.querySelectorAll('span')].every(span => span.getBoundingClientRect().right <= innerWidth)));
    if (name) {
      await page.waitForTimeout(3_900);
      await shot(page, `intro-${name}`);
    }
    await context.close();
  }
  console.log('Sprachwahl geprüft: Region, gespeicherte Auswahl, Wechsel im laufenden Chat, unveränderte Nachrichten, 1-Time, Servermeldungen, Intro und Kopfzeile von 320 bis 1280 Pixel.');
} finally {
  await browser.close();
  await new Promise(resolve => { app.close(resolve); app.closeAllConnections(); });
}
