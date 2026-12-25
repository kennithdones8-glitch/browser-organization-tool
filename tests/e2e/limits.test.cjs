// Daily limits from start to finish: set, warn, block, extra time, back to your page.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

test('limit, block, 10 more minutes', async () => {
  const hb = await launch();
  try {
    const dash = await hb.dashboard();
    const setUsage = (ytMinutes) => dash.evaluate(async (m) => {
      const k = new Date().toLocaleDateString('en-CA');
      await chrome.storage.local.set({ timeView: 'today', timeStats: { [k]: { 'youtube.com': m * 60e3, 'github.com': 30 * 60e3, 'reddit.com': 8 * 60e3 } } });
    }, ytMinutes);
    await setUsage(52);
    await dash.waitForSelector('#time li');
    await dash.hover('#time li >> nth=0');
    await dash.click('#time li >> nth=0 >> .set-limit');
    await dash.selectOption('.goal-form select', '60');
    await dash.check('.goal-form input[name=block]');
    await dash.click('.goal-form button.primary');
    await dash.click('.add-limit');
    await dash.fill('.goal-form input[name=site]', 'https://www.reddit.com/r/all');
    await dash.selectOption('.goal-form select', '15');
    await dash.click('.goal-form button.primary');
    await sleep(600);
    assert.deepEqual((await hb.store(dash, 'timeGoals')).timeGoals.map((g) => [g.domain, g.minutes, g.block]), [['youtube.com', 60, true], ['reddit.com', 15, false]]);
    assert.deepEqual(await dash.$$eval('.goal .dur', (n) => n.map((x) => x.textContent)), ['52m of 1h', '8m of 15m']);
    assert.equal((await hb.store(dash, 'goalAlerts')).goalAlerts.sent['youtube.com'], 'near');

    // Go over: the open YouTube tab moves to the limit page, keeping its address.
    const yt = await hb.ctx.newPage();
    await yt.goto('https://www.youtube.com/watch?v=1');
    await setUsage(64);
    await hb.reconcile(dash);
    await yt.waitForURL(/reason=limit/);
    assert.match(yt.url(), /site=youtube\.com&from=https:\/\/www\.youtube\.com\/watch\?v=1$/);
    assert.deepEqual(await hb.rules(), [[2000, 'youtube.com']]);

    // A focus session doesn't clear the limit's block.
    await dash.evaluate(async () => { const f = await import('/lib/focus.js'); await f.startFocus(25); await f.stopFocus(); });
    assert.deepEqual(await hb.rules(), [[2000, 'youtube.com']]);

    await yt.waitForSelector('text=is done for today.');
    await yt.click('text=10 more minutes');
    await yt.waitForURL('https://www.youtube.com/watch?v=1');
    assert.deepEqual(await hb.rules(), []);

    // Over again, then visiting another video while blocked.
    await setUsage(90);
    await hb.reconcile(dash);
    await yt.waitForURL(/reason=limit.*watch\?v=1$/); // the open tab is moved first
    await yt.evaluate(() => { location.href = 'https://www.youtube.com/watch?v=second'; }).catch(() => {}); // the navigation ends this page
    await yt.waitForURL(/reason=limit.*&from=https:\/\/www\.youtube\.com\/watch\?v=second$/);
    await yt.click('text=10 more minutes');
    await yt.waitForURL('https://www.youtube.com/watch?v=second');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
