// The dashboard opens every time Chrome opens, once, and not when switched off.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launch, sleep } = require('./helpers.cjs');

const tabs = (sw) => sw.evaluate(async () => (await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }))
  .map((w) => w.tabs.map((t) => (t.pendingUrl || t.url).replace(/^chrome-extension:\/\/\w+\//, ''))));
const dashCount = (wins) => wins.flat().filter((u) => u.startsWith('newtab/newtab.html')).length;
const closeAll = (sw) => sw.evaluate(async () => { for (const w of await chrome.windows.getAll()) await chrome.windows.remove(w.id); });

test('opens on start, again after all windows close, never twice, not when off', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'homebase-start-'));
  try {
    let hb = await launch({ profile });
    await sleep(3500);
    assert.equal(dashCount(await tabs(hb.sw)), 1, 'A: shown when Chrome starts');

    await hb.sw.evaluate(() => chrome.windows.create({ url: 'https://example.com/' }));
    await sleep(2500);
    assert.equal(dashCount(await tabs(hb.sw)), 1, 'C: a second window adds no duplicate');

    await closeAll(hb.sw);
    await sleep(1000);
    await hb.sw.evaluate(() => chrome.windows.create({ url: 'https://example.org/' }));
    await sleep(3500);
    assert.equal(dashCount(await tabs(hb.sw)), 1, 'B: shown again after every window closed');

    await hb.sw.evaluate(() => chrome.storage.local.set({ openOnStartup: false }));
    await closeAll(hb.sw);
    await sleep(800);
    await hb.sw.evaluate(() => chrome.windows.create({ url: 'https://example.org/' }));
    await sleep(3500);
    assert.equal(dashCount(await tabs(hb.sw)), 0, 'D: switched off');
    await hb.ctx.close();

    hb = await launch({ profile });
    await sleep(3500);
    assert.equal(dashCount(await tabs(hb.sw)), 0, 'E: switched off, fresh start');
    await hb.ctx.close();
  } finally { fs.rmSync(profile, { recursive: true, force: true }); }
});
