// Tasks with dates, projects and repeats; commands in the search box.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const todos = async (hb, page) => (await hb.store(page, 'todos')).todos;
const addTask = async (page, text) => { await page.fill('#todo-form input', text); await page.press('#todo-form input', 'Enter'); };
const local = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };

test('tasks: plain words, views, projects, editing, dates', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await page.fill('#todo-form input', 'Call mom tomorrow #home');
    await page.waitForSelector('#todo-hint:not([hidden])');
    assert.equal(await page.textContent('#todo-hint'), 'Due tomorrow · #home');
    await page.press('#todo-form input', 'Enter');
    for (const t of ['Water the plants', 'Report today #work', 'Watch Friday Night Lights']) await addTask(page, t);
    await sleep(400);
    const list = await todos(hb, page);
    assert.deepEqual(list.map((t) => [t.text, t.due ?? null, t.project ?? null]), [
      ['Call mom', local(1), 'home'], ['Water the plants', null, null], ['Report', local(0), 'work'], ['Watch Friday Night Lights', null, null]]);
    assert.ok(list.every((t) => typeof t.created === 'number'));

    // Today hides tomorrow's task; Upcoming shows it.
    assert.deepEqual(await page.$$eval('#todos .todo .title', (n) => n.map((x) => x.textContent)), ['Water the plants', 'Report', 'Watch Friday Night Lights']);
    assert.match(await page.textContent('.todo-seg [data-view="upcoming"]'), /Upcoming 1/);
    await page.click('.todo-seg >> text=Upcoming');
    await page.waitForSelector('#todos .day-head');
    assert.equal(await page.textContent('#todos .day-head'), `Tomorrow${new Date(local(1) + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);

    // Project filter, and new tasks join the project you're looking at.
    await page.click('.todo-seg >> text=All');
    await page.waitForSelector('.todo-seg [data-view="all"][aria-selected="true"]');
    await sleep(200);
    await page.click('.proj-filter >> text=#work');
    await page.waitForSelector('.proj-filter[aria-pressed="true"] >> text=#work');
    await sleep(200);
    assert.deepEqual(await page.$$eval('#todos .todo .title', (n) => n.map((x) => x.textContent)), ['Report']);
    await addTask(page, 'Send invoice');
    await sleep(300);
    assert.equal((await todos(hb, page)).find((t) => t.text === 'Send invoice').project, 'work');
    await page.click('.proj-filter >> text=All projects');
    await page.waitForSelector('.proj-filter[aria-pressed="true"] >> text=All projects');

    // Click to edit; typing a date there sets it.
    await page.click('#todos .todo .title >> text=Water the plants');
    await page.fill('#todos .todo-edit', 'Water the ferns next week');
    await page.press('#todos .todo-edit', 'Enter');
    await sleep(300);
    const ferns = (await todos(hb, page)).find((t) => t.text === 'Water the ferns');
    assert.ok(ferns && ferns.due > local(0));

    // The date button sets or clears a date.
    const id = ferns.id;
    await page.$eval(`#todos [data-id="${id}"] .todo-date`, (i) => { i.value = '2031-05-04'; i.dispatchEvent(new Event('change')); });
    await sleep(300);
    assert.equal((await todos(hb, page)).find((t) => t.id === id).due, '2031-05-04');
    await page.$eval(`#todos [data-id="${id}"] .todo-date`, (i) => { i.value = ''; i.dispatchEvent(new Event('change')); });
    await sleep(300);
    assert.equal((await todos(hb, page)).find((t) => t.id === id).due, undefined);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('repeating tasks come back when ticked off, and leave again when unticked', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await addTask(page, 'Take vitamins every day');
    await page.waitForSelector('#todos .todo .rep');
    await page.click('#todos .todo .check');
    await sleep(400);
    let list = await todos(hb, page);
    assert.equal(list.length, 2);
    assert.ok(list[0].done && list[0].completedAt);
    assert.deepEqual([list[1].text, list[1].done, list[1].due, list[1].repeat], ['Take vitamins', false, local(1), 'daily']);
    await page.click(`#todos [data-id="${list[0].id}"] .check`);
    await sleep(400);
    list = await todos(hb, page);
    assert.deepEqual(list.map((t) => [t.done, t.due]), [[false, local(0)]]);
  } finally { await hb.close(); }
});

test('commands in the search box', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    // Ctrl+K jumps to the search box.
    await page.click('#notes');
    await page.keyboard.press('Control+k');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search');

    const run = async (text) => {
      await page.fill('#search', text);
      await page.waitForSelector('#results li .kind >> text=Do');
      await page.press('#search', 'Enter');
      await sleep(500);
    };
    await run('add Buy milk tomorrow #home');
    assert.deepEqual((await todos(hb, page)).map((t) => [t.text, t.due, t.project]), [['Buy milk', local(1), 'home']]);
    await page.waitForSelector('.toast >> text=Added “Buy milk”');

    await run('focus 50');
    const { focus } = await hb.store(page, 'focus');
    assert.ok(focus.active && Math.abs(focus.endsAt - Date.now() - 50 * 60e3) < 10e3);
    await run('stop focus');
    assert.equal((await hb.store(page, 'focus')).focus.active, false);

    await run('limit reddit.com 15 block');
    assert.deepEqual((await hb.store(page, 'timeGoals')).timeGoals.map((g) => [g.domain, g.minutes, g.block]), [['reddit.com', 15, true]]);

    await run('note Buy stamps');
    assert.match((await hb.store(page, 'notes')).notes, /Buy stamps$/);

    await run('sunset');
    assert.equal((await hb.store(page, 'sceneMode')).sceneMode, 'sunset');

    // "help" lists commands; picking one fills it in to try.
    await page.fill('#search', 'help');
    await page.waitForSelector('#results li .kind >> text=Try');
    assert.ok((await page.$$('#results li')).length >= 10);
    await page.click('#results li >> text=focus 50');
    assert.equal(await page.inputValue('#search'), 'focus 50');
    await page.screenshot({ path: process.env.HB_SHOTS ? `${process.env.HB_SHOTS}/m3-search.png` : undefined, clip: { x: 340, y: 120, width: 760, height: 420 }, timeout: 90000 }).catch(() => {});

    // Tasks and saved windows show up in search.
    await page.fill('#search', 'milk');
    await page.waitForSelector('#results li .kind >> text=Task');
    await page.click('#results li:has(.kind:text("Task"))');
    await page.waitForSelector('#todos .todo.flash');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
