// Several notes, read-later tags and archive, and one search across everything.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const notes = async (hb, page) => (await hb.store(page, 'notesV2')).notesV2;
const tabNames = (page) => page.$$eval('#note-tabs .note-tab:not(.new)', (n) => n.map((x) => x.textContent));

test('an upgraded notes box shows up as the first note', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ schemaVersion: 3, notes: 'Shopping\neggs #home' });
      await (await import('/lib/migrate.js')).migrate();
    });
    await page.reload();
    await page.waitForSelector('#note-tabs .note-tab');
    assert.deepEqual(await tabNames(page), ['Shopping']);
    assert.equal(await page.inputValue('#notes'), 'Shopping\neggs #home');
    assert.deepEqual(await page.$$eval('#note-tags .proj', (n) => n.map((x) => x.textContent)), ['#home']);
    // Editing it keeps the old box in step, so going back to 1.1 loses nothing.
    await page.fill('#notes', 'Shopping\neggs, milk #home');
    await sleep(800);
    assert.equal((await hb.store(page, 'notes')).notes, 'Shopping\neggs, milk #home');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('several notes: create, title, switch, pin, delete with undo', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    assert.equal(await page.isHidden('#note-tabs'), true, 'no tabs until you write something');
    await page.fill('#notes', 'First thoughts #ideas');
    await sleep(800);
    await page.waitForSelector('#note-tabs .note-tab');
    assert.equal((await notes(hb, page))[0].id, 'n-main');

    await page.click('#note-tabs .note-tab.new');
    await page.waitForFunction(() => document.activeElement.id === 'note-title', null, { timeout: 5000 });
    await page.fill('#note-title', 'Recipes');
    await page.fill('#notes', 'Tomato soup #food');
    await sleep(800);
    assert.deepEqual(await tabNames(page), ['Recipes', 'First thoughts #ideas']);
    const list = await notes(hb, page);
    assert.deepEqual(list.map((n) => [n.title, n.tags]), [['', ['ideas']], ['Recipes', ['food']]]);

    // Switching shows each note's own text.
    await page.click('#note-tabs .note-tab >> text=First thoughts');
    await sleep(300);
    assert.equal(await page.inputValue('#notes'), 'First thoughts #ideas');
    assert.equal(await page.inputValue('#note-title'), '');

    // Pinning puts a note first.
    await page.click('.note-actions [aria-label^="Pin"]');
    await sleep(300);
    assert.equal((await tabNames(page))[0], 'First thoughts #ideas');

    // An empty new note you leave is tidied away.
    await page.click('#note-tabs .note-tab.new');
    await sleep(200);
    await page.click('#note-tabs .note-tab >> text=Recipes');
    await sleep(400);
    assert.equal((await notes(hb, page)).length, 2);

    // Delete, then undo.
    await page.click('.note-actions [aria-label="Delete this note"]');
    await page.waitForSelector('.toast >> text=Deleted “Recipes”');
    assert.equal((await notes(hb, page)).length, 1);
    await page.click('.toast >> text=Undo');
    await sleep(400);
    assert.deepEqual((await notes(hb, page)).map((n) => n.title).sort(), ['', 'Recipes']);

    // "note …" in the command bar adds to the open note.
    await page.fill('#search', 'note Leeks too');
    await page.waitForSelector('#results li .kind >> text=Do');
    await page.press('#search', 'Enter');
    await sleep(500);
    const open = (await hb.store(page, 'noteCurrent')).noteCurrent;
    assert.match((await notes(hb, page)).find((n) => n.id === open).body, /Leeks too$/);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('read later: tags from the note, filter, archive instead of delete', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(async () => {
      const s = await import('/lib/store.js');
      await s.addReadLater({ url: 'https://example.com/soup', title: 'Soup guide', note: 'try this #food #Weekend' });
      await s.addReadLater({ url: 'https://example.com/tax', title: 'Tax tips' });
    });
    await page.waitForSelector('#readlater li[data-id]');
    let { readLater } = await hb.store(page, 'readLater');
    const soup = readLater.find((i) => i.title === 'Soup guide');
    assert.deepEqual([soup.note, soup.tags], ['try this', ['food', 'weekend']]);
    assert.match(await page.textContent('.read-seg [data-view="unread"]'), /To read 2/);

    await page.click('#read-tags .proj-filter >> text=#food');
    await sleep(300);
    assert.deepEqual(await page.$$eval('#readlater li .title', (n) => n.map((x) => x.textContent)), ['Soup guide']);
    await page.click('#read-tags .proj-filter >> text=All tags');

    // Edit tags with the tag button.
    await page.hover(`#readlater [data-id="${readLater.find((i) => i.title === 'Tax tips').id}"]`);
    await page.click(`#readlater [data-id="${readLater.find((i) => i.title === 'Tax tips').id}"] [aria-label="Tags"]`);
    await page.fill('#readlater .tag-edit', '#money, april');
    await page.press('#readlater .tag-edit', 'Enter');
    await sleep(300);
    ({ readLater } = await hb.store(page, 'readLater'));
    assert.deepEqual(readLater.find((i) => i.title === 'Tax tips').tags, ['money', 'april']);

    // Done archives; the archive lists it; it can come back.
    await page.hover(`#readlater [data-id="${soup.id}"]`);
    await page.click(`#readlater [data-id="${soup.id}"] [aria-label^="Done"]`);
    await page.waitForSelector('.toast >> text=Archived');
    ({ readLater } = await hb.store(page, 'readLater'));
    assert.equal(typeof readLater.find((i) => i.id === soup.id).readAt, 'number');
    assert.deepEqual(await page.$$eval('#readlater li .title', (n) => n.map((x) => x.textContent)), ['Tax tips']);
    await page.click('.read-seg >> text=Archive');
    await page.waitForSelector(`#readlater [data-id="${soup.id}"]`);
    await page.hover(`#readlater [data-id="${soup.id}"]`);
    await page.click(`#readlater [data-id="${soup.id}"] [aria-label="Back to your reading list"]`);
    await sleep(300);
    ({ readLater } = await hb.store(page, 'readLater'));
    assert.equal(readLater.find((i) => i.id === soup.id).readAt, undefined);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('one search finds notes, tags, archived pages and tabs inside saved windows', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.evaluate(() => chrome.storage.local.set({
      notesV2: [{ id: 'n1', title: 'Trip plan', body: 'Budget: $400\nbook hostel #travel', tags: ['travel'], pinned: false, created: 1, updated: 1 },
        { id: 'n2', title: 'Work', body: 'nothing here', tags: [], pinned: false, created: 2, updated: 2 }],
      readLater: [{ id: 'r1', url: 'https://example.com/lisbon', title: 'Lisbon guide', note: '', added: 1, tags: ['travel'], readAt: 5 }],
      sessions: [{ id: 's1', name: 'Research', created: 1, tabs: [{ url: 'https://example.com/hostels', title: 'Cheap hostels in Lisbon' }] }],
      todos: [{ id: 't1', text: 'Pack bags', project: 'travel', done: false, created: 1 }],
    }));
    const kinds = async (q) => {
      await page.fill('#search', q);
      await page.waitForFunction((q) => document.querySelector('#results li:last-child')?.textContent.includes(q), q);
      return page.$$eval('#results li', (n) => n.map((x) => `${x.querySelector('.kind').textContent}: ${x.querySelector('.t').textContent}`));
    };
    assert.deepEqual((await kinds('#travel')).slice(0, -1).sort(), ['Archived: Lisbon guide', 'Note: Trip plan', 'Task: Pack bags']);
    assert.deepEqual((await kinds('lisbon')).slice(0, -1), ['Archived: Lisbon guide', 'In window: Cheap hostels in Lisbon']);
    assert.deepEqual((await kinds('hostel budget')).slice(0, -1), ['Note: Trip plan'], 'every word, in any order');
    assert.match(await page.textContent('#results li .u'), /Budget: \$400|book hostel/);

    // Picking a note opens it.
    await kinds('trip');
    await page.click('#results li:has(.kind:text("Note"))');
    await sleep(400);
    assert.equal(await page.inputValue('#note-title'), 'Trip plan');
    assert.equal(await page.inputValue('#search'), '');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
