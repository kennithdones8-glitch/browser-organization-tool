// Sync: settings through Chrome sync, everything through a folder.
// A second computer is played by writing its data straight into Chrome sync
// or into the folder. The "folder" is the browser's private file storage,
// which works the same way as a real folder for this.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const until = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(200); } return v; };

test('settings sync through the Chrome account: on, both directions, off', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.fill('#search', 'sync');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await page.waitForSelector('#sync[open]');
    await page.click('#sync .review-card:first-child >> text=Turn on');
    await page.waitForSelector('#sync >> text=Last synced');
    const up = await until(async () => { const all = await page.evaluate(() => chrome.storage.sync.get(null)); return all['hb:theme'] && all['hb:sceneMode'] && all; });
    assert.ok(up['hb:quickLinks'].v.length > 0 && up['hb:theme'] && up['hb:sceneMode'], 'settings went up');
    assert.equal(up['hb:todos'], undefined, 'lists like tasks never go through Chrome sync');

    // A change here goes up.
    await page.evaluate(() => chrome.storage.local.set({ theme: { accent: 'sky', glass: 'normal' } }));
    assert.ok(await until(async () => (await page.evaluate(() => chrome.storage.sync.get('hb:theme')))['hb:theme'].v.accent === 'sky'));

    // A change from the other computer comes down.
    await page.evaluate(() => chrome.storage.sync.set({ 'hb:sceneMode': { v: 'night', t: Date.now() + 1000 } }));
    assert.ok(await until(async () => (await hb.store(page, 'sceneMode')).sceneMode === 'night'));
    // An older one doesn't.
    await page.evaluate(() => chrome.storage.sync.set({ 'hb:sceneMode': { v: 'day', t: 5 } }));
    await sleep(800);
    assert.equal((await hb.store(page, 'sceneMode')).sceneMode, 'night');

    // Off: nothing more comes down.
    await page.click('#sync >> text=Turn off');
    await page.waitForSelector('#sync .review-card:first-child >> text=Turn on');
    await page.evaluate(() => chrome.storage.sync.set({ 'hb:scenePlace': { v: 'coast', t: Date.now() + 5000 } }));
    await sleep(800);
    assert.notEqual((await hb.store(page, 'scenePlace')).scenePlace, 'coast');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('turning on with settings from another computer asks which to keep', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(() => chrome.storage.sync.set({ 'hb:theme': { v: { accent: 'lilac', glass: 'solid' }, t: 1000 }, 'hb:scenePlace': { v: 'coast', t: 1000 } }));
    await page.click('#scene-btn');
    await page.click('text=Sync between computers…');
    await page.click('#sync .review-card:first-child >> text=Turn on');
    await page.waitForSelector('#sync >> text=Which should win?');
    assert.match(await page.textContent('#sync'), /2 of them differ from this one \((colors, scene|scene, colors)\)/);
    await page.click('#sync >> text=Use the other computer’s');
    await page.waitForSelector('#sync >> text=Last synced');
    assert.deepEqual(await hb.store(page, ['theme', 'scenePlace']), { theme: { accent: 'lilac', glass: 'solid' }, scenePlace: 'coast' });
    await page.waitForSelector('#scene[data-place="coast"]');
    assert.ok((await page.evaluate(() => chrome.storage.local.get('backup:pre-sync')))['backup:pre-sync'], 'a snapshot from before');

    // Undo first sync: sync off, data back.
    page.once('dialog', (d) => d.accept());
    await page.click('#sync >> text=Undo first sync');
    await page.waitForSelector('#sync .review-card:first-child >> text=Turn on');
    assert.equal((await hb.store(page, 'scenePlace')).scenePlace ?? 'lake', 'lake');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('folder sync: merges edits and deletions from another computer, both ways', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    const now = Date.now();
    await page.evaluate(() => chrome.storage.local.set({ todos: [{ id: 'a', text: 'Mine', done: false, created: 1 }, { id: 'b', text: 'Shared', done: false, created: 1 }] }));
    // The other computer already synced: it has "Shared" renamed, a new task, and a note.
    const remote = {
      app: 'homebase-sync', schemaVersion: 5, written: now,
      data: { todos: [{ id: 'b', text: 'Shared, renamed there', done: false, created: 1 }, { id: 'c', text: 'From laptop', done: false, created: 2 }],
        notesV2: [{ id: 'n-x', title: 'Laptop note', body: 'hi #laptop', tags: ['laptop'], pinned: false, created: 2, updated: 2 }] },
      journal: { items: { todos: { b: now, c: now } }, gone: {}, values: {} },
    };
    await page.evaluate(async (remote) => {
      const dir = await navigator.storage.getDirectory();
      for await (const name of dir.keys()) await dir.removeEntry(name);
      const w = await (await dir.getFileHandle('homebase-sync.json', { create: true })).createWritable();
      await w.write(JSON.stringify(remote)); await w.close();
      const sync = await import('/lib/sync-file.js');
      await sync.connectFolder(dir);
    }, remote);
    let { todos } = await hb.store(page, 'todos');
    assert.deepEqual(todos.map((t) => t.text), ['Mine', 'Shared, renamed there', 'From laptop']);
    assert.equal((await hb.store(page, 'notesV2')).notesV2[0].title, 'Laptop note');
    const readFile = (name = 'homebase-sync.json') => page.evaluate(async (name) => JSON.parse(await (await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile()).text()), name);
    assert.deepEqual((await readFile()).data.todos.map((t) => t.id), ['a', 'b', 'c'], 'the file now has everything');

    // Edit here: the file follows within a few seconds.
    await page.fill('#todo-form input', 'Added here');
    await page.press('#todo-form input', 'Enter');
    assert.ok(await until(async () => (await readFile()).data.todos.some((t) => t.text === 'Added here'), 12000), 'autosync wrote the new task');

    // The other computer deletes "Mine" (a conflict copy, as cloud drives sometimes make).
    const later = Date.now() + 1000;
    await page.evaluate(async ({ later }) => {
      const dir = await navigator.storage.getDirectory();
      const cur = JSON.parse(await (await (await dir.getFileHandle('homebase-sync.json')).getFile()).text());
      cur.data.todos = cur.data.todos.filter((t) => t.id !== 'a');
      cur.journal.gone.todos = { a: later };
      const w = await (await dir.getFileHandle('homebase-sync (1).json', { create: true })).createWritable();
      await w.write(JSON.stringify(cur)); await w.close();
      await (await import('/lib/sync-file.js')).syncNow();
    }, { later });
    ({ todos } = await hb.store(page, 'todos'));
    assert.ok(!todos.some((t) => t.id === 'a'), 'deleted there, deleted here');
    assert.ok(todos.some((t) => t.text === 'Added here'));
    assert.ok(!(await readFile()).data.todos.some((t) => t.id === 'a'));

    // The dialog shows the folder.
    await page.click('#scene-btn');
    await page.click('text=Sync between computers…');
    await page.waitForSelector('#sync >> text=Sync now');
    await page.click('#sync >> text=Sync now');
    await page.waitForSelector('.toast >> text=Synced');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
