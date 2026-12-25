// The Channel panel, against a stand-in for the video studio on this computer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./helpers.cjs');

const summary = { version: 1, channel: 'C', autopilot: true, working: true, now: { title: 'Making this', stage: 'animation', progress: { done: 50, total: 200 } }, stock: { scripts: 1, review: 1, ready: 0 }, next: null,
  youtube: { connected: true, subs: 1234, views: 90000, views28: 777, synced: 1798000000, days: [['2026-12-01', 3], ['2026-12-02', 9]], top: [{ id: 'abcdefghijk', title: '<b>Top</b>', views: 500, watched_pct: 91 }] } };

test('shows the studio, and keeps the last numbers when it closes', async () => {
  const h = await launch();
  try {
    let open = true;
    await h.ctx.route('http://127.0.0.1:8765/**', (r) => (open ? r.fulfill({ json: summary }) : r.abort()));
    const page = await h.dashboard();
    await page.waitForSelector('.channel-stats');
    const text = await page.innerText('[data-panel="channel"]');
    for (const t of ['1,234', '777', '<b>Top</b>', '91% watched', 'Making this', '2 waiting for your OK', 'Animating · 25%']) assert.ok(text.includes(t), `${t} in ${text}`);
    assert.equal(await page.getAttribute('.channel-open', 'href'), 'http://127.0.0.1:8765/#approval');
    // another program takes the usual address; the studio opens on the next one
    await h.ctx.route('http://127.0.0.1:8765/**', (r) => r.fulfill({ json: { hello: 'not the studio' } }));
    await h.ctx.route('http://127.0.0.1:8766/**', (r) => (open ? r.fulfill({ json: summary }) : r.abort()));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.channel-open')?.href === 'http://127.0.0.1:8766/#approval');
    open = false;
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#channel-when').textContent.startsWith('Studio closed'));
    assert.ok((await page.innerText('#channel')).includes('1,234'));
    assert.equal(await page.locator('.channel-open').count(), 0);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
