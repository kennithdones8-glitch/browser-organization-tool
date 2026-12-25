process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const A = await import('../../lib/analytics.js');
const { migrateData } = await import('../../lib/migrate.js');
const MIN = 60000, H = 60 * MIN;

test('dates', () => {
  assert.equal(A.addDays('2026-12-25', 7), '2027-01-01');
  assert.equal(A.addDays('2026-03-08', -1), '2026-03-07', 'across a clock change');
  assert.deepEqual(A.daysUpTo('2026-12-25', 3), ['2026-12-23', '2026-12-24', '2026-12-25']);
});

test('a day boils down to a total, top sites and limits', () => {
  const s = A.daySummary({ 'a.com': 3 * MIN, 'm.youtube.com': 50 * MIN, 'youtube.com': 20 * MIN }, [{ domain: 'youtube.com', minutes: 60 }], { 'youtube.com': 10 * MIN });
  assert.equal(s.total, 73 * MIN);
  assert.deepEqual(s.sites[0], ['m.youtube.com', 50 * MIN]);
  assert.deepEqual(s.goals['youtube.com'], { limit: 70 * MIN, used: 70 * MIN });
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s${i}.com`, i]));
  assert.equal(A.daySummary(many).sites.length, A.TOP_SITES);
  assert.equal(A.daySummary(many).goals, undefined);
});

test('rollup summarizes finished days once and prunes old ones', () => {
  const stats = { '2026-12-23': { 'a.com': H }, '2026-12-24': { 'a.com': 2 * H }, '2026-12-25': { 'a.com': MIN } };
  const log = A.rollupDays({ '2026-12-23': { total: 5 }, '2026-01-01': { total: 1 } }, stats, [], {}, '2026-12-25', 90);
  assert.deepEqual(Object.keys(log).sort(), ['2026-12-23', '2026-12-24'], 'not today; not older than 90 days');
  assert.equal(log['2026-12-23'].total, 5, 'an existing summary is never redone');
  assert.equal(log['2026-12-24'].total, 2 * H);
  assert.deepEqual(Object.keys(A.pruneDays({ '2026-12-19': 1, '2026-12-18': 1 }, '2026-12-25', 7)), ['2026-12-19']);
});

test('focus sessions are logged with whether they finished', () => {
  const start = new Date('2026-12-25T09:00').getTime();
  const focus = { active: true, startedAt: start, endsAt: start + 25 * MIN, plannedMin: 25 };
  assert.deepEqual(A.focusEntry(focus, start + 25 * MIN), { id: `f-${start}`, start, end: start + 25 * MIN, plannedMin: 25, completed: true });
  const early = A.focusEntry(focus, start + 10 * MIN);
  assert.deepEqual([early.completed, early.end - start], [false, 10 * MIN]);
  assert.equal(A.focusEntry(focus, start + 3 * H).end, start + 25 * MIN, 'ending late never counts extra time');
  assert.equal(A.focusEntry({ active: false }, start), null);
  assert.equal(A.focusEntry({ active: true, startedAt: start, endsAt: start + 50 * MIN }, start).plannedMin, 50, 'older sessions without plannedMin');
});

test('the weekly review', () => {
  const t = (k, h) => new Date(`${k}T${h}`).getTime();
  const data = {
    timeStats: { '2026-12-25': { 'news.com': 2 * H }, '2026-12-24': { 'news.com': 3 * H, 'mail.com': H } },
    dayLog: {
      '2026-12-22': { total: 2 * H, sites: [['news.com', 2 * H]], goals: { 'news.com': { limit: H, used: 2 * H } } },
      '2026-12-23': { total: H, sites: [['mail.com', H]], goals: { 'news.com': { limit: H, used: 0 } } },
      '2026-12-15': { total: 4 * H, sites: [['news.com', 4 * H]] },
      '2026-12-16': { total: 4 * H, sites: [['news.com', 4 * H]] },
      '2026-12-17': { total: 2 * H, sites: [['news.com', 2 * H]] },
    },
    focusLog: [
      { id: 1, start: t('2026-12-24', '09:00'), end: t('2026-12-24', '09:50'), plannedMin: 50, completed: true },
      { id: 2, start: t('2026-12-25', '09:00'), end: t('2026-12-25', '09:10'), plannedMin: 25, completed: false },
      { id: 3, start: t('2026-12-10', '09:00'), end: t('2026-12-10', '10:00'), plannedMin: 60, completed: true },
    ],
    taskLog: { '2026-12-24': 3, '2026-12-25': 1, '2026-12-18': 2 },
    timeGoals: [{ domain: 'news.com', minutes: 150 }],
  };
  const r = A.weekReview(data, '2026-12-25', '2026-12-25');
  assert.deepEqual([r.start, r.end, r.days.length], ['2026-12-19', '2026-12-25', 7]);
  assert.equal(r.time.total, 9 * H);
  assert.equal(r.time.prev, 10 * H);
  assert.equal(r.time.average, 9 * H / 4, 'averaged over days with tracking');
  assert.equal(r.time.busiest, '2026-12-24');
  assert.deepEqual([r.focus.minutes, r.focus.sessions, r.focus.completed, r.focus.best], [60, 2, 1, '2026-12-24']);
  assert.deepEqual([r.tasks.done, r.tasks.prev, r.tasks.best], [4, 2, '2026-12-24']);
  // Limits: today isn't counted while you're within it.
  assert.deepEqual(r.limits, [{ domain: 'news.com', kept: 1, of: 3, over: H }], 'over on the 22nd and 24th, kept on the 23rd');
  assert.deepEqual(r.sites.map((s) => [s.domain, s.ms / H, s.prev / H]), [['news.com', 7, 10], ['mail.com', 2, 0]]);
  assert.equal(r.hasData, true);

  const old = A.weekReview(data, '2026-12-11', '2026-12-25');
  assert.deepEqual([old.focus.minutes, old.hasData], [60, true]);
  assert.equal(A.weekReview(data, '2026-01-07', '2026-12-25').hasData, false);
  assert.equal(A.weekReview({}, '2026-12-25', '2026-12-25').hasData, false);
});

test('change wording', () => {
  assert.equal(A.change(110, 100), '10% more than last week');
  assert.equal(A.change(50, 100), '50% less than last week');
  assert.equal(A.change(101, 100), 'about the same as last week');
  assert.equal(A.change(5, 0), null);
});

test('upgrading starts the task count from tasks already done', () => {
  const done = new Date('2026-12-20T15:00').getTime();
  const out = migrateData({ schemaVersion: 4, todos: [{ id: 'a', text: 'x', done: true, completedAt: done }, { id: 'b', text: 'y', done: false }] }, 4);
  assert.deepEqual(out.taskLog, { '2026-12-20': 1 });
});
