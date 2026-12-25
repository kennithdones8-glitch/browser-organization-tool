// Saving data safely: simultaneous changes, notes in two tabs, forms that keep
// what you typed, backup and restore, upgrades.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./helpers.cjs');

test('changes made at the same moment are all kept', async () => {
  const hb = await launch();
  try {
    const [a, b] = [await hb.dashboard(), await hb.dashboard()];
    await a.evaluate(() => chrome.storage.local.set({ todos: [], readLater: [] }));
    await Promise.all([a, b].map((p, n) => p.evaluate(async (n) => {
      const s = await import('/lib/store.js');
      await Promise.all(Array.from({ length: 25 }, (_, i) => s.update('todos', (t) => [...t, { id: `${n}-${i}`, text: `task ${n}-${i}`, done: false }])));
      await Promise.all(Array.from({ length: 10 }, (_, i) => s.addReadLater({ url: `https://example.com/${n}/${i}`, title: `${n}-${i}` })));
    }, n)));
    const { todos, readLater } = await hb.store(a, ['todos', 'readLater']);
    assert.equal(todos.length, 50);
    assert.equal(readLater.length, 20);
  } finally { await hb.close(); }
});

test('notes typed in two tabs never silently overwrite each other', async () => {
  const hb = await launch();
  try {
    const [a, b] = [await hb.dashboard(), await hb.dashboard()];
    await a.fill('#notes', 'written in tab A');
    await a.waitForTimeout(800);
    // Tab B had loaded A's text through the live update; typing there just saves.
    assert.equal(await b.inputValue('#notes'), 'written in tab A');
    await b.fill('#notes', 'written in tab B');
    await b.waitForTimeout(800);
    assert.equal((await hb.store(a, 'notes')).notes, 'written in tab B');
    assert.equal(await a.inputValue('#notes'), 'written in tab B', 'tab A follows when it has no unsaved typing');

    // Now both have unsaved typing at once.
    await a.focus('#notes');
    await a.keyboard.type(' plus A');
    await b.focus('#notes');
    await b.keyboard.type(' plus B');
    await a.waitForTimeout(1200);
    const conflicts = (await a.$$('#notes-conflict')).length + (await b.$$('#notes-conflict')).length;
    assert.equal(conflicts, 1, 'the tab that saved second is asked');
    const loser = (await a.$('#notes-conflict')) ? a : b;
    await loser.click('#notes-conflict >> text=Keep mine');
    await loser.waitForTimeout(400);
    assert.equal((await hb.store(a, 'notes')).notes, await loser.inputValue('#notes'));
  } finally { await hb.close(); }
});

test('the daily-limit form keeps what you typed when time updates', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(() => chrome.storage.local.set({ timeView: 'today' }));
    await page.click('.add-limit');
    await page.fill('.goal-form input[name=site]', 'netflix.com');
    await page.selectOption('.goal-form select', '30');
    await page.check('.goal-form input[name=block]');
    await page.evaluate(() => chrome.storage.local.set({ timeStats: { [new Date().toLocaleDateString('en-CA')]: { 'github.com': 600000 } } }));
    await page.waitForTimeout(500);
    assert.equal(await page.inputValue('.goal-form input[name=site]'), 'netflix.com');
    assert.equal(await page.inputValue('.goal-form select'), '30');
    assert.ok(await page.isChecked('.goal-form input[name=block]'));
    await page.click('.goal-form button.primary');
    await page.waitForTimeout(400);
    assert.deepEqual((await hb.store(page, 'timeGoals')).timeGoals.map((g) => [g.domain, g.minutes, g.block]), [['netflix.com', 30, true]]);
  } finally { await hb.close(); }
});

test('back up, wipe, restore: identical data; merge; undo', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      const s = await import('/lib/store.js');
      await s.update('todos', () => [{ id: 't1', text: 'one', done: false }, { id: 't2', text: 'two', done: true }]);
      await s.set('notes', 'my notes');
      await s.set('notesV2', [{ id: 'n-main', title: '', body: 'my notes', tags: [], pinned: false, created: 1, updated: 1 }, { id: 'n-2', title: 'Recipes', body: 'soup #food', tags: ['food'], pinned: true, created: 2, updated: 2 }]);
      await s.addReadLater({ url: 'https://example.com/a', title: 'A' });
      await s.set('sceneMode', 'night');
    });
    // Export through the real menu button.
    await page.click('#scene-btn');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Back up to a file')]);
    assert.match(download.suggestedFilename(), /^homebase-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(require('node:fs').readFileSync(await download.path(), 'utf8'));
    const before = await page.evaluate(async () => (await import('/lib/migrate.js')).userData(await chrome.storage.local.get(null)));
    // The background owns these and may update them at any moment (its minute check).
    const volatile = (d) => { for (const k of ['weather', 'goalAlerts', 'timeStats']) delete d[k]; return d; };
    volatile(before);

    // Wipe, then restore with Replace through the menu.
    await page.evaluate(() => chrome.storage.local.clear());
    await page.reload();
    await page.click('#scene-btn');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('text=Restore from a file…')]);
    await chooser.setFiles(await download.path());
    await page.waitForSelector('.restore-list');
    assert.match(await page.textContent('.restore-list'), /2 to-dos/);
    page.once('dialog', (d) => d.accept());
    await page.click('.restore-actions >> text=Replace');
    await page.waitForSelector('text=Restored.');
    const after = await page.evaluate(async () => (await import('/lib/migrate.js')).userData(await chrome.storage.local.get(null)));
    assert.deepEqual(volatile(after), before);
    assert.equal(file.data.notes, 'my notes');

    // Merge into changed data: new items added, yours kept.
    await page.evaluate(() => chrome.storage.local.set({ todos: [{ id: 't1', text: 'one, edited', done: false }, { id: 't9', text: 'new here', done: false }], notes: 'newer notes', notesV2: [{ id: 'n-main', title: '', body: 'newer notes', tags: [], pinned: false, created: 1, updated: 5 }] }));
    await page.evaluate(async (text) => { const b = await import('/lib/backup.js'); await b.importData(b.parseBackup(text), 'merge'); }, JSON.stringify(file));
    const merged = await hb.store(page, ['todos', 'notes', 'notesV2']);
    assert.deepEqual(merged.todos.map((t) => t.text), ['one, edited', 'new here', 'two']);
    assert.deepEqual(merged.notesV2.map((n) => [n.id, n.body]), [['n-main', 'newer notes'], ['n-main-backup', 'my notes'], ['n-2', 'soup #food']], 'a note written differently is kept as a copy');
    assert.equal(merged.notes, 'newer notes', 'the old notes box follows the first note');

    // Undo puts back what was there just before the merge.
    page.once('dialog', (d) => d.accept());
    await page.click('#scene-btn');
    await page.click('#scene-btn');
    await page.click('text=Undo last restore');
    await page.waitForSelector('text=Undone.');
    assert.deepEqual((await hb.store(page, 'todos')).todos.map((t) => t.text), ['one, edited', 'new here']);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('upgrading old data keeps everything and leaves a snapshot', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const old = { todos: [{ id: 'x', text: 'from 0.8', done: false }], notes: 'old notes', readLater: [{ id: 'r', url: 'https://example.com/', title: 'E', note: '', added: 1 }] };
    const result = await page.evaluate(async (old) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set(old); // what 0.8 stored: no schemaVersion
      return (await import('/lib/migrate.js')).migrate();
    }, old);
    assert.deepEqual(result, { from: 1, to: 5, migrated: true });
    const all = await page.evaluate(() => chrome.storage.local.get(null));
    assert.deepEqual(all.todos.map(({ created, ...t }) => t), old.todos);
    assert.equal(all.notes, 'old notes');
    assert.equal(all.schemaVersion, 5);
    assert.deepEqual(all.notesV2.map((n) => [n.id, n.body]), [['n-main', 'old notes']], 'the notes box becomes the first note');
    assert.ok(all.todos.every((t) => typeof t.created === 'number'), 'tasks get a created time');
    assert.deepEqual(all['backup:pre-v5'].data.todos, old.todos);
    // Running it again does nothing.
    assert.equal((await page.evaluate(async () => (await import('/lib/migrate.js')).migrate())).migrated, false);
    // Bad data is set aside, not deleted.
    await page.evaluate(() => chrome.storage.local.set({ todos: 'not a list' }));
    assert.deepEqual(await page.evaluate(async () => (await import('/lib/store.js')).get('todos')), []);
    assert.equal((await hb.store(page, 'quarantine:todos'))['quarantine:todos'], 'not a list');
  } finally { await hb.close(); }
});
