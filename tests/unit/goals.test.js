import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalStatus, warnAt, limitMs } from '../../lib/goals.js';
import { todayKey } from '../../lib/store.js';

const MIN = 60e3;
const goal = (domain, minutes, block = false) => ({ id: domain, domain, minutes, block });

test('warning comes 10 minutes before, or at 25% for short limits', () => {
  assert.equal(warnAt(goal('a.com', 60)), 10 * MIN);
  assert.equal(warnAt(goal('a.com', 15)), 3.75 * MIN);
});

test('extra time adds to today only', () => {
  assert.equal(limitMs(goal('a.com', 60), { 'a.com': 10 * MIN }), 70 * MIN);
  assert.equal(limitMs(goal('a.com', 60), undefined), 60 * MIN);
});

test('status counts subdomains and sorts out ok / near / over', () => {
  const stats = { [todayKey()]: { 'www.youtube.com': 30 * MIN, 'm.youtube.com': 22 * MIN, 'reddit.com': 20 * MIN, 'x.com': 1 * MIN } };
  const goals = [goal('youtube.com', 60), goal('reddit.com', 15), goal('x.com', 30)];
  const [yt, rd, x] = goalStatus(goals, stats, {});
  assert.equal(yt.used, 52 * MIN);
  assert.equal(yt.state, 'near');
  assert.equal(rd.state, 'over');
  assert.equal(rd.left, -5 * MIN);
  assert.equal(x.state, 'ok');
});

test('a site that merely ends the same way is not counted', () => {
  const stats = { [todayKey()]: { 'notyoutube.com': 90 * MIN } };
  assert.equal(goalStatus([goal('youtube.com', 60)], stats, {})[0].used, 0);
});

test('"10 more minutes" turns over back into near', () => {
  const stats = { [todayKey()]: { 'youtube.com': 64 * MIN } };
  const extra = { [todayKey()]: { 'youtube.com': 14 * MIN } }; // 4 min over + 10
  assert.equal(goalStatus([goal('youtube.com', 60)], stats, extra)[0].state, 'near');
});
