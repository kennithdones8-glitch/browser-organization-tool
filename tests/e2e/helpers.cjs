// Starts Chromium with Homebase loaded from this folder, in a throwaway profile.
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const EXT = path.resolve(__dirname, '../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch({ profile, viewport = { width: 1440, height: 900 } } = {}) {
  const dir = profile || fs.mkdtempSync(path.join(os.tmpdir(), 'homebase-test-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true, channel: 'chromium', reducedMotion: 'reduce', viewport,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  // Never touch the real network: sites used in tests get a tiny page, the weather a 503.
  await ctx.route(/^https?:\/\/(www\.)?(youtube|reddit|example)\.(com|org)\//, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Test page</title><h1>page</h1>' }));
  await ctx.route(/open-meteo\.com|google\.com\/s2\/favicons/, (r) => r.fulfill({ status: 503, body: '' }));
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const errors = [];
  const watch = (p) => p.on('pageerror', (e) => errors.push(`${p.url().split('/').slice(3).join('/')}: ${e.message}`));
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const url = (p) => `chrome-extension://${id}/${p}`;
  return {
    ctx, sw, id, dir, errors, url,
    async dashboard(query = '') {
      const page = await ctx.newPage();
      await page.goto(url(`newtab/newtab.html${query}`), { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#dock .dock-item');
      return page;
    },
    store: (page, keys) => page.evaluate((k) => chrome.storage.local.get(k), keys),
    rules: () => sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => [r.id, r.condition.requestDomains?.[0]])),
    // Ask the background to bring blocking in line with storage (what the minute timer does).
    reconcile: (page) => page.evaluate(() => chrome.runtime.sendMessage({ type: 'reconcile' })),
    async close() { await ctx.close(); if (!profile) fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

module.exports = { launch, sleep, EXT };
