import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

const app = createApp();
await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${app.address().port}`;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errors = [];
const text = 'Zeile eins\n<b>Zeile zwei</b>';

// In every state exactly one box shows, and both round buttons sit on its upper edge.
async function assertFrame(page, id) {
  await page.locator(`#${id}`).waitFor();
  await page.waitForTimeout(450);
  const state = await page.evaluate(() => {
    const box = element => element.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.frame .one-time-card')].filter(card => card.checkVisibility());
    const [card] = cards.map(box);
    return { ids: cards.map(element => element.id), wide: document.documentElement.scrollWidth > innerWidth,
      border: parseFloat(getComputedStyle(cards[0]).borderTopWidth),
      buttons: ['show-info', 'close-page'].map(name => box(document.getElementById(name)))
        .map(button => button.width === 44 && button.left >= card.left && button.right <= card.right && Math.abs(button.top + 22 - card.top) < 3) };
  });
  assert.deepEqual({ ...state, border: state.border >= 1 }, { ids: [id], wide: false, border: true, buttons: [true, true] }, id);
}
// The gradient edge really circles.
async function assertCircling(page, selector) {
  const angle = () => page.locator(selector).evaluate(element => getComputedStyle(element).getPropertyValue('--edge-angle'));
  const before = await angle();
  await page.waitForTimeout(200);
  assert.notEqual(await angle(), before, selector);
}

try {
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    const context = await browser.newContext({ viewport, locale: 'de-AT', timezoneId: 'Europe/Vienna', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const visit = async url => { await page.goto('about:blank'); await page.goto(url); };
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

    await visit(`${origin}/1time`);
    await assertFrame(page, 'create');
    assert.equal(await page.locator('#ttl').inputValue(), '1440');
    // The film begins where it explains 1-Time, on every opening and in both languages.
    for (const [language, start] of [['en', 54.25], ['de', 53], ['de', 53]]) {
      await page.locator(`[data-language="${language}"]`).click();
      await page.locator('#show-info').click();
      const film = page.locator('#info video');
      await film.evaluate(video => { video.muted = true; });
      await page.locator('#info .film-play').click();
      await page.waitForFunction(() => { const video = document.querySelector('#info video'); return !video.paused && !video.seeking && video.readyState > 2; });
      const time = await film.evaluate(video => video.currentTime);
      assert.ok(time >= start && time < start + 2, `${language}: ${time}`);
      await page.keyboard.press('Escape');
      await page.locator('#info').waitFor({ state: 'hidden' });
    }
    await page.locator('#text').fill(text);
    assert.equal(await page.locator('#text-count').textContent(), `${text.length} / 4.000`);
    await page.locator('#create [type="submit"]').click();
    await assertFrame(page, 'links');
    assert.equal(await page.locator('.is-done').count(), 0);
    await page.locator('#close-page').click();
    assert.equal(await page.locator('#leave').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.locator('[data-copy="message-link"]').click();
    await page.locator('#step-copy.is-done').waitFor();
    const link = await clipboard();
    assert.match(link, /\/1time#read\./);

    // Looking up, a failure and trying again all keep the box.
    let answer = route => route.abort();
    await page.route('**/api/1time/status', route => answer(route));
    await visit(link);
    await page.locator('#retry').waitFor();
    await assertFrame(page, 'check');
    let release;
    const held = new Promise(resolve => { release = resolve; });
    answer = async route => { await held; await route.continue(); };
    await page.locator('#retry').click();
    await page.getByText('Nachricht wird gesucht …').waitFor();
    await assertFrame(page, 'check');
    release();
    await assertFrame(page, 'read');
    await assertCircling(page, '#read');

    await page.locator('#open').click();
    await page.locator('#read.is-opening').waitFor();
    await assertFrame(page, 'revealed');
    await assertCircling(page, '#revealed');
    assert.equal(await page.locator('#message-text').textContent(), text);
    // The button in the box and the round one do the same.
    await page.locator(viewport.width < 700 ? '#close-message' : '#close-page').click();
    await assertFrame(page, 'done');
    assert.equal(await page.locator('#message-text').textContent(), '');
    assert.equal(await page.locator('#done .spent-icon').isVisible(), false);

    // Closing while the envelope opens neither shows the message nor leaves the page.
    await visit(`${origin}/1time`);
    await page.locator('#text').fill(text);
    await page.locator('#create [type="submit"]').click();
    await visit(await page.locator('#message-link').evaluate(input => new Promise(resolve => { const look = () => input.value ? resolve(input.value) : setTimeout(look, 20); look(); })));
    await page.locator('#open').click();
    await page.locator('#read.is-opening').waitFor();
    await page.locator('#close-page').click();
    await page.waitForTimeout(1_200);
    await assertFrame(page, 'done');
    assert.equal(await page.locator('#message-text').textContent(), '');

    for (const url of [link, `${origin}/1time#kaputt`, `${origin}/1time#destroy.${'0'.repeat(32)}.${'A'.repeat(43)}`]) {
      await visit(url);
      await assertFrame(page, 'done');
      assert.equal(await page.locator('#done .spent-icon').isVisible(), true);
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('1-Time geprüft: Schreiben, Link, Suche, Fehler, Lesen, Schließen und Ende, immer mit Rahmen, von 320 bis 1280 Pixel.');
} finally {
  await browser.close();
  await new Promise(resolve => { app.close(resolve); app.closeAllConnections(); });
}
