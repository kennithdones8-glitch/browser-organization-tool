// The everyday basics still work, with no errors on any page.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./helpers.cjs');

test('dashboard, panels, search, popup and menu', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const links = await page.$$eval('#dock .dock-item .dock-label', (n) => n.map((x) => x.textContent));
    assert.deepEqual(links.slice(0, 6), ['YouTube', 'Gmail', 'Google', 'Maps', 'Drive', 'Calendar']);

    await page.fill('#todo-form input', 'Water the plants');
    await page.press('#todo-form input', 'Enter');
    await page.waitForSelector('.todo .title');
    assert.equal(await page.textContent('.todo .title'), 'Water the plants');

    await page.evaluate(async () => (await import('/lib/store.js')).addReadLater({ url: 'https://example.com/article', title: 'An article' }));
    await page.waitForSelector('#readlater a.title');
    assert.equal(await page.textContent('#readlater a.title'), 'An article');

    await page.fill('#search', 'article');
    await page.waitForSelector('#results li');
    assert.match(await page.textContent('#results'), /An article/);

    await page.click('#scene-btn');
    assert.match(await page.textContent('.menu-version'), /^Homebase \d+\.\d+\.\d+$/);
    assert.match(await page.textContent('#scene-menu'), /Back up to a file/);

    const popup = await hb.ctx.newPage();
    await popup.goto(hb.url('popup/popup.html'));
    await popup.waitForTimeout(500);

    const { schemaVersion } = await hb.store(page, 'schemaVersion');
    assert.equal(schemaVersion, 4);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
