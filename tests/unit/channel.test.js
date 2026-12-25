import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSummary, nowLine } from '../../lib/channel.js';

const good = { version: 1, channel: 'C', working: true, now: { title: 'T', stage: 'animation', progress: { done: 50, total: 200 } }, stock: { scripts: 1, review: 2, ready: 3 }, next: { title: 'N', at: 1000 },
  youtube: { connected: true, subs: 5, views: 9, views28: 7, synced: 2000, days: [['2026-12-01', 3], ['bad', 1], ['2026-12-02', 'x']], top: [{ id: 'abcdefghijk', title: 'V', views: 3, watched_pct: 88.4 }, { id: 'javascript:x', title: 'no' }] } };

test('a studio summary is cut down to what the panel shows', () => {
  const s = cleanSummary(good);
  assert.equal(nowLine(s), 'Animating · 25%');
  assert.deepEqual(s.youtube.days, [['2026-12-01', 3]]);
  assert.deepEqual(s.youtube.top.map((v) => v.id), ['abcdefghijk']);
  assert.equal(s.next.at, 1000000);
});

test('before YouTube is connected there are no made-up numbers', () => {
  assert.equal(cleanSummary({ ...good, youtube: { connected: false } }).youtube, null);
  for (const junk of [null, 'x', {}, { version: 2 }]) assert.equal(cleanSummary(junk), null);
});
