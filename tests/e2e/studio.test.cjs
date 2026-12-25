// Places, seasons, and customizing the layout and colors.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const order = (page) => page.$$eval('#panels > .col', (cols) => cols.map((c) => [...c.querySelectorAll(':scope > [data-panel]:not([hidden])')].map((p) => p.dataset.panel)));

test('place and season from the scene menu', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    assert.equal(await page.getAttribute('#scene', 'data-place'), 'lake');
    await page.click('#scene-btn');
    await page.click('.menu-chip >> text=Coast');
    await page.waitForSelector('#scene[data-place="coast"]');
    await page.click('#scene-btn');
    await page.click('#scene-btn');
    await page.click('.menu-chip >> text=Autumn');
    await page.waitForSelector('#scene[data-season="autumn"]');
    assert.deepEqual(await hb.store(page, ['scenePlace', 'sceneSeason']), { scenePlace: 'coast', sceneSeason: 'autumn' });
    // Kept after a reload; Auto goes back to the date's season.
    await page.reload();
    await page.waitForSelector('#scene[data-place="coast"][data-season="autumn"]');
    await page.evaluate(() => chrome.storage.local.set({ sceneSeason: 'auto' }));
    const expected = await page.evaluate(async () => (await import('/lib/sky-time.js')).seasonOf(new Date()));
    await page.waitForSelector(`#scene[data-season="${expected}"]`);
    // A weather city south of the equator flips it.
    await page.evaluate(() => chrome.storage.local.set({ weatherSettings: { enabled: false, place: { name: 'Sydney', lat: -33.87, lon: 151.21 }, units: 'C' } }));
    const south = await page.evaluate(async () => (await import('/lib/sky-time.js')).seasonOf(new Date(), true));
    await page.waitForSelector(`#scene[data-season="${south}"]`);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('customize: arrows, hide and show, drag, reset with undo, colors', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    assert.deepEqual(await order(page), [['todo', 'notes'], ['tabs', 'snoozed', 'read'], ['focus', 'time', 'channel']]);
    assert.equal(await page.isHidden('.panel-tools'), true, 'no tools until you customize');

    await page.click('#scene-btn');
    await page.click('text=Customize layout & colors…');
    await page.waitForSelector('#studio:not([hidden])');

    await page.click('[aria-label="Move Notes up"]');
    await page.click('[aria-label="Move Time left"]');
    await sleep(300);
    assert.deepEqual(await order(page), [['notes', 'todo'], ['tabs', 'time', 'snoozed', 'read'], ['focus', 'channel']], 'Time keeps its place (second) in the next column');

    await page.click('[aria-label="Hide Snoozed"]');
    await sleep(300);
    assert.equal(await page.isHidden('[data-panel="snoozed"]'), true);
    await page.click('#studio .menu-chip >> text=Snoozed');
    await sleep(300);
    assert.deepEqual((await order(page))[0], ['notes', 'todo', 'snoozed'], 'back at the bottom of the shortest column');

    // Drag Focus to the top of the first column.
    await page.dragAndDrop('[data-panel="focus"] .panel-tools', '[data-panel="notes"]', { targetPosition: { x: 40, y: 10 } });
    await sleep(300);
    assert.deepEqual((await order(page))[0], ['focus', 'notes', 'todo', 'snoozed']);

    // Survives a reload (tools hidden again).
    await page.reload();
    await page.waitForSelector('#dock .dock-item');
    assert.deepEqual((await order(page))[0], ['focus', 'notes', 'todo', 'snoozed']);
    await page.fill('#search', 'customize');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await page.waitForSelector('#studio:not([hidden])');

    // Reset, then undo.
    await page.click('#studio >> text=Reset layout');
    await sleep(300);
    assert.deepEqual(await order(page), [['todo', 'notes'], ['tabs', 'snoozed', 'read'], ['focus', 'time', 'channel']]);
    await page.click('.toast >> text=Undo');
    await sleep(300);
    assert.deepEqual((await order(page))[0], ['focus', 'notes', 'todo', 'snoozed']);

    // Colors and glass.
    await page.click('.swatch >> text=Mint');
    await page.click('#studio .menu-chip >> text=Solid');
    await sleep(300);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--amber').trim()), '#92e6c3');
    assert.equal(await page.getAttribute('html', 'data-glass'), 'solid');
    const alpha = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--glass').match(/[\d.]+\)$/)[0].slice(0, -1)));
    assert.ok(alpha > 0.6, `solid panels are less see-through (${alpha})`);
    await page.click('.swatch >> text=Amber');
    await sleep(200);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--amber')), '', 'Amber is the original look');

    // Escape finishes.
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('#studio'), true);
    assert.equal(await page.isHidden('.panel-tools'), true);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
