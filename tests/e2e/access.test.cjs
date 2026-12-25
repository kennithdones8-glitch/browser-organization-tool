// Usable by touch and keyboard, undo for removals, clear error messages, private icons.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./helpers.cjs');

test('touch screens see every action button; nothing is under 24px', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      await chrome.storage.local.set({ todos: [{ id: 'a', text: 'A task', done: false }], timeView: 'today',
        timeStats: { [new Date().toLocaleDateString('en-CA')]: { 'github.com': 600000 } } });
    });
    await page.waitForSelector('.todo .row-actions');
    const cdp = await hb.ctx.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); // a touch screen: no hover
    assert.ok(await page.evaluate(() => matchMedia('(hover: none)').matches));
    await page.waitForTimeout(400); // let the fade-in finish
    const hidden = await page.$$eval('.row-actions, .set-limit', (n) => n.filter((x) => getComputedStyle(x).opacity !== '1').map((x) => x.className));
    assert.deepEqual(hidden, []);
    const small = await page.$$eval('button', (bs) => bs.filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.height && (r.width < 24 || r.height < 24); }).map((b) => b.className || b.textContent));
    assert.deepEqual(small, []);
  } finally { await hb.close(); }
});

test('removing things can be undone', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(() => chrome.storage.local.set({ todos: [
      { id: 'a', text: 'first', done: false }, { id: 'b', text: 'second', done: true }, { id: 'c', text: 'third', done: true }] }));
    await page.waitForSelector('.todo >> nth=2');
    await page.hover('.todo >> nth=0');
    await page.click('.todo >> nth=0 >> [aria-label="Delete task"]');
    await page.waitForSelector('.toast >> text=Deleted “first”');
    await page.click('.toast >> text=Undo');
    await page.waitForTimeout(300);
    assert.deepEqual((await hb.store(page, 'todos')).todos.map((t) => t.id), ['a', 'b', 'c'], 'back in its place');

    await page.click('#todo-clear');
    await page.waitForSelector('.toast >> text=Cleared 2 finished tasks');
    assert.deepEqual((await hb.store(page, 'todos')).todos.map((t) => t.id), ['a']);
    await page.click('.toast >> text=Undo');
    await page.waitForTimeout(300);
    assert.deepEqual((await hb.store(page, 'todos')).todos.map((t) => t.id), ['a', 'b', 'c']);

    // Read later, sessions and quick links work the same way.
    await page.evaluate(async () => (await import('/lib/store.js')).addReadLater({ url: 'https://example.com/x', title: 'Saved' }));
    await page.hover('#readlater li');
    await page.click('#readlater [aria-label^="Done"]'); // archives it (1.2)
    await page.click('.toast >> text=Undo');
    await page.waitForTimeout(300);
    const { readLater } = await hb.store(page, 'readLater');
    assert.deepEqual([readLater.length, readLater[0].readAt], [1, undefined]);
  } finally { await hb.close(); }
});

test('quick links can be reordered with the keyboard', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.click('.ghost-tile >> text=Edit');
    await page.focus('#dock .dock-item >> nth=0');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    const labels = await page.$$eval('#dock .dock-item:not(.ghost-tile) .dock-label', (n) => n.map((x) => x.textContent));
    assert.deepEqual(labels.slice(0, 2), ['Gmail', 'YouTube']);
    assert.equal(await page.evaluate(() => document.activeElement.querySelector('.dock-label')?.textContent), 'YouTube', 'focus follows the link');
  } finally { await hb.close(); }
});

test('a storage problem shows a message', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(() => { Promise.reject(new Error('QUOTA_BYTES quota exceeded')); });
    await page.waitForSelector('.toast.error >> text=storage is full');
  } finally { await hb.close(); }
});

test('site icons stay private unless you allow Google', async () => {
  const hb = await launch();
  try {
    const google = [];
    hb.ctx.on('request', (r) => { if (r.url().includes('google.com/s2/favicons')) google.push(r.url()); });
    const page = await hb.dashboard();
    await page.evaluate(async () => (await import('/lib/store.js')).addReadLater({ url: 'https://example.com/x', title: 'Saved' }));
    await page.waitForTimeout(1500);
    assert.deepEqual(google, [], 'no requests to Google by default');
    assert.ok(await page.$('#dock .site-icon.letter'), 'sites Chrome has no icon for get a letter');

    await page.evaluate(() => chrome.storage.local.set({ googleIcons: true }));
    await page.waitForTimeout(1500);
    assert.ok(google.length > 0, 'with the option on, missing icons come from Google');
  } finally { await hb.close(); }
});
