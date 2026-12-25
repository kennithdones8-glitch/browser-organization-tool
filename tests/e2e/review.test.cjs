// Analytics: the focus log, the task count, day summaries and the weekly review.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const local = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };

test('focus sessions and finished tasks are recorded', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    // Focus: start, then stop early.
    await page.fill('#search', 'focus 25');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await sleep(1500);
    await page.fill('#search', 'stop focus');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await sleep(600);
    const { focusLog } = await hb.store(page, 'focusLog');
    assert.equal(focusLog.length, 1);
    assert.deepEqual([focusLog[0].plannedMin, focusLog[0].completed], [25, false]);
    assert.ok(focusLog[0].end - focusLog[0].start >= 1000);

    // A session that runs out is logged as finished (the background ends it).
    await page.evaluate(async () => {
      const now = Date.now();
      await chrome.storage.local.set({ focus: { active: true, startedAt: now - 60e3, endsAt: now - 1000, plannedMin: 1 } });
      await chrome.runtime.sendMessage({ type: 'reconcile' });
    });
    await sleep(600);
    const log2 = (await hb.store(page, 'focusLog')).focusLog;
    assert.deepEqual(log2.map((f) => f.completed), [false, true]);
    assert.equal((await hb.store(page, 'focus')).focus.active, false);

    // Tasks: tick off two, untick one.
    for (const t of ['One', 'Two']) { await page.fill('#todo-form input', t); await page.press('#todo-form input', 'Enter'); }
    await page.waitForSelector('#todos .todo >> nth=1');
    await page.click('#todos .todo >> nth=0 >> .check');
    await sleep(300);
    await page.click('#todos .todo:not(.done) .check');
    await sleep(300);
    assert.deepEqual((await hb.store(page, 'taskLog')).taskLog, { [local(0)]: 2 });
    await page.click('#todos .todo.done .check >> nth=0');
    await sleep(300);
    assert.deepEqual((await hb.store(page, 'taskLog')).taskLog, { [local(0)]: 1 });
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('finished days are summarized and the review shows your week', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const H = 3600e3;
    await page.evaluate(({ y, d2, H, old }) => chrome.storage.local.set({
      timeStats: { [y]: { 'news.com': 3 * H, 'mail.com': H }, [d2]: { 'news.com': H } },
      timeGoals: [{ id: 'g', domain: 'news.com', minutes: 120, block: false }],
      dayLog: { [old]: { total: 1, sites: [] } },
      taskLog: { [y]: 4 },
      focusLog: [{ id: 'f1', start: new Date(`${y}T09:00`).getTime(), end: new Date(`${y}T09:50`).getTime(), plannedMin: 50, completed: true }],
    }), { y: local(-1), d2: local(-2), H, old: local(-200) });

    // Open from the Time panel; finished days get summarized on the way.
    await page.click('#review-open');
    await page.waitForSelector('#review[open] .review-card');
    const { dayLog } = await hb.store(page, 'dayLog');
    assert.deepEqual(Object.keys(dayLog).sort(), [local(-2), local(-1)], 'yesterday and the day before; the 200-day-old one is pruned');
    assert.deepEqual(dayLog[local(-1)].goals, { 'news.com': { limit: 2 * H, used: 3 * H } });

    const cards = await page.$$eval('#review .review-card', (n) => n.map((c) => [c.querySelector('h3').textContent, c.querySelector('.review-big').textContent]));
    assert.deepEqual(cards, [['Time online', '5h'], ['Focus', '50 min'], ['Tasks done', '4'], ['Daily limits', '1 of 2 days'], ['Top sites', 'news.com']]);
    assert.equal(await page.$$eval('#review .week-chart .day', (n) => n.length), 7);

    // Step back a week: nothing there. Forward again is allowed, past today is not.
    assert.equal(await page.isDisabled('#review [aria-label="Next week"]'), true);
    await page.click('#review [aria-label="Previous week"]');
    await page.waitForSelector('#review .empty');
    await page.click('#review [aria-label="Next week"]');
    await page.waitForSelector('#review .review-card');

    // History setting.
    await page.selectOption('#review select', '30');
    await sleep(300);
    assert.equal((await hb.store(page, 'historyDays')).historyDays, 30);

    // Escape closes; the command bar opens it again.
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('#review'), true);
    await page.fill('#search', 'review');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await page.waitForSelector('#review[open]');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
