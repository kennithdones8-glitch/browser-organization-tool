import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackChange, mergeSync, pruneJournal, emptyJournal, isSyncFile, GONE_KEEP, TRACKED, CHROME_KEYS } from '../../lib/sync-core.js';
import { DEFAULTS } from '../../lib/store.js';

test('every synced key is a real setting', () => {
  for (const k of TRACKED) assert.ok(k in DEFAULTS, k);
  assert.ok(CHROME_KEYS.every((k) => !['todos', 'notesV2', 'readLater', 'timeStats'].includes(k)), 'big lists never go through Chrome sync');
});

test('the journal notes added, changed and deleted items', () => {
  let j = emptyJournal();
  j = trackChange(j, 'todos', [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }], [{ id: 'a', text: 'x!' }, { id: 'c', text: 'z' }], 100);
  assert.deepEqual(j.items.todos, { a: 100, c: 100 });
  assert.deepEqual(j.gone.todos, { b: 100 });
  assert.equal(j.values.todos, 100);
  j = trackChange(j, 'todos', [{ id: 'a', text: 'x!' }], [{ id: 'a', text: 'x!' }, { id: 'b', text: 'back' }], 200);
  assert.deepEqual([j.items.todos.b, j.gone.todos.b], [200, undefined], 'adding it again clears the deletion');
  j = trackChange(j, 'theme', { accent: 'amber' }, { accent: 'rose' }, 300);
  assert.equal(j.values.theme, 300);
  assert.deepEqual(trackChange(j, 'theme', { a: 1 }, { a: 1 }, 400), j, 'no change, no note');
});

test('newest version of each item wins; yours on a tie', () => {
  const local = { data: { todos: [{ id: 'a', text: 'mine' }, { id: 'b', text: 'only mine' }] }, journal: { items: { todos: { a: 100 } }, gone: {}, values: {} } };
  const remote = { data: { todos: [{ id: 'a', text: 'theirs' }, { id: 'c', text: 'only theirs' }] }, journal: { items: { todos: { a: 200 } }, gone: {}, values: {} } };
  const m = mergeSync(local, remote, ['todos']);
  assert.deepEqual(m.data.todos.map((t) => t.text), ['theirs', 'only mine', 'only theirs']);
  assert.deepEqual(m.changed, ['todos']);
  assert.equal(m.journal.items.todos.a, 200);
  const tie = mergeSync({ data: { todos: [{ id: 'a', text: 'mine' }] } }, { data: { todos: [{ id: 'a', text: 'theirs' }] } }, ['todos']);
  assert.equal(tie.data.todos[0].text, 'mine');
  assert.deepEqual(tie.changed, []);
});

test('deleted stays deleted, unless it was changed afterwards', () => {
  const local = { data: { notesV2: [{ id: 'n1', body: 'x' }, { id: 'n2', body: 'y' }] }, journal: { items: { notesV2: { n1: 100, n2: 100 } }, gone: {}, values: {} } };
  const remote = { data: { notesV2: [{ id: 'n2', body: 'y' }] }, journal: { items: {}, gone: { notesV2: { n1: 150 } }, values: {} } };
  assert.deepEqual(mergeSync(local, remote, ['notesV2']).data.notesV2.map((n) => n.id), ['n2']);
  local.journal.items.notesV2.n1 = 300; // edited here after the other computer deleted it
  assert.deepEqual(mergeSync(local, remote, ['notesV2']).data.notesV2.map((n) => n.id), ['n1', 'n2']);
  // And the other way: deleted here, still there.
  const m = mergeSync({ data: { notesV2: [] }, journal: { items: {}, gone: { notesV2: { n9: 50 } }, values: {} } }, { data: { notesV2: [{ id: 'n9' }] }, journal: { items: { notesV2: { n9: 40 } }, gone: {}, values: {} } }, ['notesV2']);
  assert.deepEqual([m.data.notesV2, m.changed], [[], []]);
});

test('settings: newest wins; counts: the larger wins', () => {
  const local = { data: { theme: { accent: 'rose' }, sceneMode: 'night', taskLog: { d1: 2, d2: 5 }, timeStats: { d1: { 'a.com': 10 } }, dayLog: { d1: { total: 5 } } }, journal: { items: {}, gone: {}, values: { theme: 100, sceneMode: 500 } } };
  const remote = { data: { theme: { accent: 'mint' }, sceneMode: 'day', taskLog: { d1: 3 }, timeStats: { d1: { 'a.com': 4, 'b.com': 7 } }, dayLog: { d1: { total: 9 }, d0: { total: 1 } } }, journal: { items: {}, gone: {}, values: { theme: 200, sceneMode: 400 } } };
  const m = mergeSync(local, remote, ['theme', 'sceneMode', 'taskLog', 'timeStats', 'dayLog']);
  assert.deepEqual(m.data.theme, { accent: 'mint' });
  assert.equal(m.data.sceneMode, 'night');
  assert.deepEqual(m.data.taskLog, { d1: 3, d2: 5 });
  assert.deepEqual(m.data.timeStats, { d1: { 'a.com': 10, 'b.com': 7 } });
  assert.deepEqual(m.data.dayLog, { d1: { total: 9 }, d0: { total: 1 } });
  assert.deepEqual(m.changed.sort(), ['dayLog', 'taskLog', 'theme', 'timeStats']);
});

test('old deletions are forgotten after 30 days', () => {
  const j = pruneJournal({ items: {}, gone: { todos: { old: 0, recent: GONE_KEEP } }, values: {} }, GONE_KEEP + 10);
  assert.deepEqual(j.gone.todos, { recent: GONE_KEEP });
});

test('sync file names, including conflict copies', () => {
  for (const n of ['homebase-sync.json', 'homebase-sync (1).json', 'homebase-sync(2).json', 'Homebase-Sync - laptop.json']) assert.ok(isSyncFile(n), n);
  for (const n of ['homebase-backup-2026-12-01.json', 'homebase-sync.json.tmp', 'notes.json']) assert.ok(!isSyncFile(n), n);
});
