// Focus sessions always end, blocked tabs find their way back, snoozed tabs are never lost.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

test('a focus session ends even if Chrome dropped its timer', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      const f = await import('/lib/focus.js');
      await f.startFocus(1);
      await chrome.alarms.clear('focusEnd'); // what a restart or update can do
      await chrome.storage.local.set({ focus: { active: true, endsAt: Date.now() - 1000, startedAt: Date.now() - 61000 } });
    });
    assert.ok((await hb.rules()).length > 0);
    await hb.reconcile(page); // what the minute timer and a waking worker do
    assert.equal((await hb.store(page, 'focus')).focus.active, false);
    assert.deepEqual(await hb.rules(), []);
  } finally { await hb.close(); }
});

test('a running session gets its timer and rules back', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      const f = await import('/lib/focus.js');
      await f.startFocus(25);
      await chrome.alarms.clear('focusEnd');
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id) });
    });
    await hb.reconcile(page);
    await sleep(300);
    assert.equal((await hb.rules()).length, 6);
    assert.ok(await hb.sw.evaluate(async () => !!(await chrome.alarms.get('focusEnd'))));
    await page.evaluate(async () => (await import('/lib/focus.js')).stopFocus());
  } finally { await hb.close(); }
});

test('focus-blocked tabs remember their page', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const tab = await hb.ctx.newPage();
    await tab.goto('https://www.reddit.com/r/plants');
    await page.evaluate(async () => (await import('/lib/focus.js')).startFocus(25));
    await tab.waitForURL(/blocked\.html/);
    assert.match(tab.url(), /&from=https:\/\/www\.reddit\.com\/r\/plants$/);
    await tab.evaluate(() => { location.href = 'https://www.youtube.com/watch?v=abc'; }).catch(() => {}); // the navigation ends this page
    await tab.waitForURL(/site=youtube\.com&from=https:\/\/www\.youtube\.com\/watch\?v=abc$/);
    await page.evaluate(async () => (await import('/lib/focus.js')).stopFocus());
    await tab.waitForSelector('text=Back to your page', { timeout: 5000 });
    await tab.click('text=Back to your page');
    await tab.waitForURL('https://www.youtube.com/watch?v=abc');
  } finally { await hb.close(); }
});

test('a snoozed tab stays listed until it really reopens', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const due = { id: 's1', url: 'https://example.com/later', title: 'Later', wakeAt: Date.now() - 1000, created: Date.now() };
    const failed = await page.evaluate(async (due) => {
      await chrome.storage.local.set({ snoozed: [due] });
      const m = await import('/lib/snooze.js');
      const create = chrome.tabs.create;
      chrome.tabs.create = () => Promise.reject(new Error('window went away'));
      const opened = await m.wakeDue();
      chrome.tabs.create = create;
      return { opened: opened.length, list: (await chrome.storage.local.get('snoozed')).snoozed };
    }, due);
    assert.equal(failed.opened, 0);
    assert.equal(failed.list.length, 1);
    assert.equal(failed.list[0].tries, 1);

    const ok = await page.evaluate(async () => {
      const opened = await (await import('/lib/snooze.js')).wakeDue();
      return { opened: opened.length, list: (await chrome.storage.local.get('snoozed')).snoozed.length };
    });
    assert.deepEqual(ok, { opened: 1, list: 0 });
    await sleep(500);
    const urls = await hb.sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.pendingUrl || t.url));
    assert.equal(urls.filter((u) => u === 'https://example.com/later').length, 1, 'opened exactly once');
  } finally { await hb.close(); }
});
