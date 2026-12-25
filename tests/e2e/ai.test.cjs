// Smart features. The test browser has no built-in AI, so a stand-in model is
// added to every page; it records what it was asked and gives fixed answers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launch, sleep } = require('./helpers.cjs');

const fakeModel = () => {
  window.__asked = [];
  window.LanguageModel = {
    availability: async () => localStorage.getItem('fake-ai') || 'available',
    create: async (o = {}) => {
      o.monitor?.({ addEventListener: (_n, f) => [0.5, 1].forEach((loaded) => f({ loaded })) });
      localStorage.setItem('fake-ai', 'available');
      return {
        prompt: async (text, opts = {}) => {
          window.__asked.push({ system: o.initialPrompts?.[0]?.content || '', text, schema: !!opts.responseConstraint });
          if (opts.responseConstraint) {
            const ids = JSON.parse(text.split('Tasks (JSON): ')[1]).map((t) => t.id);
            return JSON.stringify({ suggestions: [{ id: ids[0], project: 'Home', due: null }, { id: 'made-up', project: 'x', due: null }] });
          }
          if (/morning briefing/.test(o.initialPrompts?.[0]?.content)) return 'A calm day: just call the plumber.';
          if (/reflection/.test(o.initialPrompts?.[0]?.content)) return 'You did well this week.';
          return '- Point one\n- Point two\n- Point three';
        },
        destroy() {},
      };
    },
  };
};

async function command(page, text) {
  await page.fill('#search', text);
  await page.waitForSelector('#results li .kind >> text=Do');
  await page.press('#search', 'Enter');
}

async function start(status = 'available') {
  const hb = await launch();
  await hb.ctx.addInitScript(fakeModel);
  const page = await hb.dashboard();
  if (status !== 'available') { await page.evaluate((s) => localStorage.setItem('fake-ai', s), status); await page.reload(); await page.waitForSelector('#dock .dock-item'); }
  return { hb, page };
}

test('off by default: no AI buttons, briefing still works from your lists', async () => {
  const { hb, page } = await start();
  try {
    await page.evaluate(() => chrome.storage.local.set({ todos: [{ id: 't1', text: 'Call the plumber', done: false, created: 1, due: new Date().toLocaleDateString('en-CA') }],
      readLater: [{ id: 'r1', url: 'https://example.com/a', title: 'A page', added: Date.now() }] }));
    await page.waitForSelector('#readlater li');
    assert.equal(await page.locator('#readlater [aria-label="Summarize with AI"]').count(), 0);
    await command(page, 'today');
    await page.waitForSelector('#brief[open]');
    assert.match(await page.textContent('#brief .brief-facts'), /Due today: “Call the plumber”\./);
    assert.equal(await page.locator('#brief .ai-text').count(), 0);
    assert.equal(await page.evaluate(() => window.__asked.length), 0, 'the model is never asked while off');
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('turning it on: download, briefing paragraph, task suggestions with undo', async () => {
  const { hb, page } = await start('downloadable');
  try {
    await page.evaluate(() => chrome.storage.local.set({ todos: [
      { id: 't1', text: 'Call the plumber', done: false, created: 1, due: new Date().toLocaleDateString('en-CA') },
      { id: 't2', text: 'Fix the sink', done: false, created: 2 }] }));
    await page.click('#scene-btn');
    await page.click('text=Smart features…');
    await page.waitForSelector('#ai[open]');
    await page.click('#ai >> role=radio[name="On this computer"]');
    await page.click('#ai >> text=Download the model');
    await page.waitForSelector('#ai >> text=Ready. It runs on this computer.');
    assert.deepEqual((await hb.store(page, 'aiSettings')).aiSettings, { mode: 'local' });
    await page.keyboard.press('Escape');

    await command(page, 'today');
    await page.waitForSelector('#brief .ai-text >> text=A calm day: just call the plumber.');
    const asked = await page.evaluate(() => window.__asked[0]);
    assert.match(asked.text, /Due today: “Call the plumber”/);

    await page.click('#brief >> text=Suggest projects & dates for 2 tasks');
    await page.waitForSelector('#brief .suggest-list li');
    assert.equal(await page.locator('#brief .suggest-list li').count(), 1, 'the made-up task id was dropped');
    assert.match(await page.textContent('#brief .suggest-list'), /Call the plumber#home/);
    await page.click('#brief >> text=Apply selected');
    await page.waitForSelector('.toast >> text=Updated 1 task');
    let { todos } = await hb.store(page, 'todos');
    assert.equal(todos[0].project, 'home');
    assert.equal(todos[0].text, 'Call the plumber', 'task text is never changed');
    await page.click('.toast >> text=Undo');
    await sleep(300);
    ({ todos } = await hb.store(page, 'todos'));
    assert.equal(todos[0].project, undefined);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('summarize a saved page, and reflect on the week', async () => {
  const { hb, page } = await start();
  try {
    await page.evaluate(() => chrome.storage.local.set({ aiSettings: { mode: 'local' },
      readLater: [{ id: 'r1', url: 'https://example.com/article', title: 'An article', added: Date.now() }],
      timeStats: { [new Date().toLocaleDateString('en-CA')]: { 'example.com': 3600000 } } }));
    await hb.ctx.route('https://example.com/article', (r) => r.fulfill({ contentType: 'text/html', body: '<nav>menu</nav><article><h1>Hi</h1><p>' + 'Some real article text here. '.repeat(10) + '</p></article><script>x()</script>' }));
    await page.click('#readlater [aria-label="Summarize with AI"]');
    await page.waitForSelector('#readlater .summary >> text=Point one');
    const asked = await page.evaluate(() => window.__asked.at(-1).text);
    assert.match(asked, /^Hi Some real article text here\./, 'only the article text, no menu or script');
    assert.match((await hb.store(page, 'readLater')).readLater[0].summary, /- Point one\n- Point two/);
    await page.click('#readlater .summary [aria-label="Hide summary"]');
    await page.waitForSelector('#readlater [aria-label="Summarize with AI"]');

    await command(page, 'review');
    await page.waitForSelector('#review[open]');
    await page.click('#review >> text=Reflect on this week');
    await page.waitForSelector('#review .ai-text >> text=You did well this week.');
    assert.match(await page.evaluate(() => window.__asked.at(-1).text), /Time online: 1h/);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});

test('a browser without built-in AI: the option is disabled and explained', async () => {
  const hb = await launch();
  try {
    const page = await hb.dashboard();
    await command(page, 'ai');
    await page.waitForSelector('#ai[open]');
    assert.ok(await page.isDisabled('#ai >> role=radio[name="On this computer"]'));
    assert.match(await page.textContent('#ai'), /doesn’t have built-in AI yet|isn’t available here/);
    assert.deepEqual(hb.errors, []);
  } finally { await hb.close(); }
});
