import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
const app = createApp();
if (!process.env.CHAT_TEST_ORIGIN) await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
const origin = process.env.CHAT_TEST_ORIGIN || `http://127.0.0.1:${app.address().port}`;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errors = [];
try {
  const owner = await browser.newPage({ locale: 'de-AT' });
  const guest = await browser.newPage({ locale: 'de-AT' });
  await owner.clock.install();
  for (const page of [owner, guest]) page.on('pageerror', error => errors.push(error.message));
  const create = async () => {
    await owner.goto(origin);
    await owner.getByRole('button', { name: 'Chat', exact: true }).click();
    await owner.waitForFunction(() => document.getElementById('invitation').value.includes('#invite='));
    return owner.locator('#invitation').inputValue();
  };
  // A server swapping even one public-key byte must fail before consuming the invitation.
  const invitation = await create();
  let joinRequests = 0;
  guest.on('request', request => { if (request.url().endsWith('/api/join')) joinRequests++; });
  await guest.route('**/api/prepare', async route => {
    const response = await route.fetch(); const data = await response.json();
    const bytes = Buffer.from(data.publicKey, 'base64url'); bytes[0] ^= 1;
    data.publicKey = bytes.toString('base64url');
    await route.fulfill({ response, json: data });
  });
  await guest.goto(invitation);
  await guest.getByRole('button', { name: 'Gespräch beitreten', exact: true }).click();
  await guest.waitForFunction(() => document.getElementById('notice').textContent.includes('passt nicht zur Einladung'));
  assert.equal(joinRequests, 0);
  assert.equal(await owner.locator('#send').isDisabled(), true);
  await owner.getByRole('button', { name: 'Gespräch beenden', exact: true }).click();
  await owner.clock.runFor(9000);
  await owner.waitForFunction(() => document.getElementById('conversation').hidden);
  await guest.unroute('**/api/prepare');
  // A corrupt automatic key confirmation must leave sending disabled on both browsers.
  const next = await create();
  await guest.route('**/api/join', async route => {
    const body = route.request().postDataJSON();
    const bytes = Buffer.from(body.proofB, 'base64url'); bytes[0] ^= 1;
    body.proofB = bytes.toString('base64url');
    await route.continue({ postData: JSON.stringify(body) });
  });
  await guest.goto(next);
  await guest.getByRole('button', { name: 'Gespräch beitreten', exact: true }).click();
  await owner.waitForFunction(() => document.getElementById('connection').textContent === 'Schlüsselaustausch abgebrochen');
  assert.equal(await owner.locator('#send').isDisabled(), true);
  assert.equal(await guest.locator('#send').isDisabled(), true);
  assert.equal(await owner.locator('#messages').textContent(), '');
  await owner.getByRole('button', { name: 'Gespräch beenden', exact: true }).click();
  await owner.clock.runFor(9000);
  await owner.waitForFunction(() => document.getElementById('conversation').hidden);
  await guest.waitForFunction(() => document.getElementById('conversation').hidden);
  // A backend with an old protocol response must not create a legacy invitation.
  await owner.route('**/api/rooms', async route => {
    const response = await route.fetch(); const data = await response.json();
    delete data.protocol;
    await route.fulfill({ response, json: data });
  });
  await owner.getByRole('button', { name: 'Neuen Chat starten', exact: true }).click();
  await owner.waitForFunction(() => document.getElementById('notice').textContent.includes('Server neu starten'));
  assert.equal(await owner.locator('#invitation').inputValue(), '');
  assert.equal(await owner.locator('#conversation').isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Browser-Angriffstests bestanden: öffentlicher Schlüssel manipuliert, Schlüsselbestätigung manipuliert, alter Server abgewiesen; kein Versand und kein stiller Rückfall.');
} finally {
  await browser.close();
  if (app.listening) await new Promise(resolve => { app.close(resolve); app.closeAllConnections(); });
  else app.close();
}
