process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { briefingFacts, briefingPrompt, checkSuggestions, tasksToOrganize, tasksPrompt } = await import('../../lib/briefing.js');

const NOW = new Date('2026-12-25T08:00:00');
const MIN = 60000;

test('the briefing lists your day from your own data', () => {
  const facts = briefingFacts({
    now: NOW,
    todos: [
      { id: 1, text: 'Taxes', due: '2026-12-20' }, { id: 2, text: 'Call mom', due: '2026-12-25' },
      { id: 3, text: 'Gym', due: '2026-12-26' }, { id: 4, text: 'Done one', due: '2026-12-25', done: true }, { id: 5, text: 'Someday' },
    ],
    snoozed: [{ title: 'Recipe', wakeAt: new Date('2026-12-25T18:00').getTime() }, { title: 'Later', wakeAt: new Date('2026-12-27T09:00').getTime() }],
    goals: [{ goal: { domain: 'youtube.com' }, used: 20 * MIN, limit: 60 * MIN, left: 40 * MIN, state: 'ok' }, { goal: { domain: 'x.com' }, used: 0, limit: 30 * MIN, left: 30 * MIN, state: 'ok' }],
    weather: { label: 'Light snow', temp: '-2°' },
    focusYesterdayMin: 50,
  });
  assert.deepEqual(facts.map((f) => f.text), [
    'One task is overdue: “Taxes”.',
    'Due today: “Call mom”.',
    'Tomorrow: “Gym”.',
    'A snoozed tab comes back today: “Recipe”.',
    '40 of 60 minutes left on youtube.com today.',
    'You focused for 50 minutes yesterday.',
    'Weather: light snow, -2°.',
  ]);
  assert.match(briefingPrompt(facts, NOW), /^Today is Friday, December 25\. Facts:\n- One task is overdue/);
});

test('quiet days', () => {
  assert.deepEqual(briefingFacts({ now: NOW }).map((f) => f.kind), ['empty']);
  const f = briefingFacts({ now: NOW, todos: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] });
  assert.equal(f[0].text, 'Nothing is due today. 3 tasks have no date, like “a”, “b” and 1 more.');
});

test('AI task suggestions are checked before you see them', () => {
  const todos = [
    { id: 'a', text: 'Buy milk' }, { id: 'b', text: 'Report', project: 'work' },
    { id: 'c', text: 'Pay rent', due: '2027-01-01' }, { id: 'd', text: 'Old', done: true },
  ];
  const raw = { suggestions: [
    { id: 'a', project: '#Home Stuff', due: '2026-12-26' },
    { id: 'b', project: 'other', due: '2026-12-31' }, // keeps its project; gets a date
    { id: 'c', project: 'home', due: '2026-12-01' },  // the date it has stays; a past date is ignored anyway
    { id: 'd', project: 'x', due: null },             // done
    { id: 'zzz', project: 'x', due: null },           // made up
    { id: 'a', project: 'dup', due: null },           // repeated
    { id: 'c', project: 'home', due: '2026-02-30' },
    { id: 'b', project: null, due: '2099-01-01' },    // too far
  ] };
  assert.deepEqual(checkSuggestions(raw, todos, NOW).map(({ label, ...s }) => s), [
    { id: 'a', text: 'Buy milk', project: 'home-stuff', due: '2026-12-26' },
    { id: 'b', text: 'Report', due: '2026-12-31' },
    { id: 'c', text: 'Pay rent', project: 'home' },
  ]);
  assert.deepEqual(checkSuggestions('nonsense', todos, NOW), []);
  assert.deepEqual(checkSuggestions({ suggestions: [{ id: 'a', project: 'x'.repeat(40) }] }, todos, NOW), []);
});

test('only tasks missing something are sent to be organized', () => {
  const todos = [{ id: 'a', text: 'x' }, { id: 'b', text: 'y', project: 'p', due: '2027-01-01' }, { id: 'c', text: 'z', done: true }];
  assert.deepEqual(tasksToOrganize(todos).map((t) => t.id), ['a']);
  assert.match(tasksPrompt(todos, NOW), /Existing projects: p\.\nTasks \(JSON\): \[\{"id":"a","text":"x","project":null,"due":null\}\]/);
});
