// Tasks typed in plain words, in a fixed time zone.
process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { parseTask, nextDue, fmtDue, describe, taskView, projectsOf } = await import('../../lib/tasks.js');

const FRI = new Date('2026-12-25T10:00:00'); // a Friday
const p = (s, now = FRI) => parseTask(s, now);

test('dates at the end of a task', () => {
  assert.deepEqual(p('Call mom tomorrow #home'), { text: 'Call mom', due: '2026-12-26', project: 'home', repeat: null });
  assert.equal(p('Report fri').due, '2026-12-25', 'today counts as "fri" on a Friday');
  assert.equal(p('Report on monday').due, '2026-12-28');
  assert.equal(p('Plan next week').due, '2026-12-28');
  assert.equal(p('Dentist next tue').due, '2026-12-29', 'next week’s Tuesday');
  assert.equal(p('Call next fri').due, '2027-01-01');
  assert.equal(p('Renew in 3 days').due, '2026-12-28');
  assert.equal(p('Renew in 2 weeks').due, '2027-01-08');
  assert.equal(p('Party dec 31').due, '2026-12-31');
  assert.equal(p('Taxes apr 15').due, '2027-04-15');
  assert.equal(p('Taxes 15th april').due, '2027-04-15');
  assert.equal(p('Flights dec 2').due, '2027-12-02', 'a date that has passed means next year');
  assert.equal(p('Pay rent by friday').text, 'Pay rent');
});

test('names that only look like dates are left alone', () => {
  assert.equal(p('Watch Friday Night Lights').due, null);
  assert.deepEqual(p('Tomorrow'), { text: 'Tomorrow', due: null, project: null, repeat: null });
  assert.equal(p('Feb 30 party').due, null);
  assert.equal(p('#work').text, '#work');
});

test('repeats', () => {
  assert.deepEqual(p('Pay rent every month'), { text: 'Pay rent', due: '2026-12-25', project: null, repeat: 'monthly' });
  assert.equal(p('Gym every monday').due, '2026-12-28');
  assert.equal(p('Gym every monday').repeat, 'weekly');
  assert.equal(p('Standup weekdays', new Date('2026-12-26T10:00:00')).due, '2026-12-28', 'starts Monday when added on a weekend');
  assert.equal(p('Water plants daily #home').project, 'home');
});

test('the next date of a repeating task', () => {
  assert.equal(nextDue({ repeat: 'daily', due: '2026-12-25' }, FRI), '2026-12-26');
  assert.equal(nextDue({ repeat: 'daily', due: '2026-12-20' }, FRI), '2026-12-26', 'never in the past');
  assert.equal(nextDue({ repeat: 'weekdays', due: '2026-12-25' }, FRI), '2026-12-28');
  assert.equal(nextDue({ repeat: 'weekly', due: '2027-01-01' }, FRI), '2027-01-08', 'done early: the week after');
  assert.equal(nextDue({ repeat: 'monthly', due: '2026-01-31' }, new Date('2026-01-31T09:00')), '2026-02-28', 'the 31st becomes the last day');
  assert.equal(nextDue({ repeat: 'monthly', due: '2026-02-28' }, new Date('2026-02-28T09:00')), '2026-03-28');
  assert.equal(nextDue({ due: '2026-12-25' }, FRI), null);
});

test('across a daylight-saving change dates stay whole days', () => {
  const sat = new Date('2026-03-07T23:30:00');
  assert.equal(p('x tomorrow', sat).due, '2026-03-08');
  assert.equal(nextDue({ repeat: 'daily', due: '2026-03-07' }, sat), '2026-03-08');
  assert.equal(fmtDue('2026-03-08', sat).label, 'Tomorrow');
});

test('how dates read', () => {
  assert.deepEqual(fmtDue('2026-12-25', FRI), { label: 'Today', state: 'today' });
  assert.equal(fmtDue('2026-12-26', FRI).label, 'Tomorrow');
  assert.equal(fmtDue('2026-12-24', FRI).state, 'overdue');
  assert.equal(fmtDue('2026-12-20', FRI).state, 'overdue');
  assert.equal(fmtDue('2026-12-30', FRI).state, 'soon');
  assert.equal(describe(p('Call mom tomorrow #home'), FRI), 'Due tomorrow · #home');
  assert.equal(describe(p('Rent every month'), FRI), 'Due today · every month');
});

test('views and projects', () => {
  const todos = [
    { id: 'a', text: 'undated' }, { id: 'b', text: 'today', due: '2026-12-25', project: 'work' },
    { id: 'c', text: 'late', due: '2026-12-01' }, { id: 'd', text: 'later', due: '2027-01-09', project: 'home' },
    { id: 'e', text: 'soon', due: '2026-12-27', project: 'work' },
  ];
  assert.deepEqual(taskView(todos, 'today', null, FRI).map((t) => t.id), ['a', 'b', 'c']);
  assert.deepEqual(taskView(todos, 'upcoming', null, FRI).map((t) => t.id), ['e', 'd']);
  assert.deepEqual(taskView(todos, 'all', 'work', FRI).map((t) => t.id), ['b', 'e']);
  assert.deepEqual(projectsOf(todos), ['home', 'work']);
});
