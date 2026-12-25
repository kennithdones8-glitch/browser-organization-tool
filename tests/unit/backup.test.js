import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateData, SCHEMA_VERSION, userData } from '../../lib/migrate.js';
import { mergeValue, summarize, parseBackup } from '../../lib/backup.js';

test('migrations keep every field (version 1 → current)', () => {
  const v1 = { todos: [{ id: 'a', text: 'x', done: false }], notes: 'hi', quickLinks: [], timeStats: { '2026-12-01': { 'a.com': 5 } } };
  const out = migrateData(v1, 1);
  assert.deepEqual(out.todos.map(({ created, ...t }) => t), v1.todos);
  assert.equal(typeof out.todos[0].created, 'number', 'version 3 adds a created time');
  assert.equal(v1.todos[0].created, undefined, 'the original is untouched');
  if (v1.notes?.trim()) assert.equal(out.notesV2[0].body, v1.notes, 'version 4 turns the notes box into the first note');
  assert.equal(out.notes, 'hi');
  assert.notEqual(out, v1, 'works on a copy');
});

test('internal keys never count as your data', () => {
  assert.deepEqual(Object.keys(userData({ todos: [], 'backup:pre-v2': {}, 'quarantine:notes': 1 })), ['todos']);
});

test('merge adds new list items and keeps yours', () => {
  const cur = [{ id: 'a', text: 'mine' }];
  const inc = [{ id: 'a', text: 'old copy' }, { id: 'b', text: 'new' }];
  assert.deepEqual(mergeValue('todos', cur, inc), [{ id: 'a', text: 'mine' }, { id: 'b', text: 'new' }]);
});

test('merge skips the same page or site under a different id', () => {
  assert.equal(mergeValue('readLater', [{ id: '1', url: 'https://a.com/x' }], [{ id: '2', url: 'https://a.com/x' }]).length, 1);
  assert.equal(mergeValue('quickLinks', [{ id: '1', url: 'https://www.youtube.com/' }], [{ id: 'd', url: 'https://youtube.com' }]).length, 1);
  assert.equal(mergeValue('timeGoals', [{ id: '1', domain: 'x.com' }], [{ id: '2', domain: 'x.com' }]).length, 1);
});

test('merge of notes, sites, time history and settings', () => {
  assert.equal(mergeValue('notes', '', 'from file'), 'from file');
  assert.equal(mergeValue('notes', 'mine\nfrom file', 'from file'), 'mine\nfrom file');
  assert.match(mergeValue('notes', 'mine', 'theirs'), /mine[\s\S]*From backup[\s\S]*theirs/);
  assert.deepEqual(mergeValue('blockedSites', ['a.com'], ['a.com', 'b.com']), ['a.com', 'b.com']);
  assert.deepEqual(mergeValue('timeStats', { d: { a: 5, b: 1 } }, { d: { a: 3, c: 2 }, e: { a: 1 } }), { d: { a: 5, b: 1, c: 2 }, e: { a: 1 } });
  assert.equal(mergeValue('sceneMode', 'night', 'day'), 'night');
  assert.equal(mergeValue('sceneMode', undefined, 'day'), 'day');
});

test('snoozed tabs stay in wake order after a merge', () => {
  const out = mergeValue('snoozed', [{ id: 'a', wakeAt: 30 }], [{ id: 'b', wakeAt: 10 }]);
  assert.deepEqual(out.map((i) => i.id), ['b', 'a']);
});

test('summary says what is in the file and what is new', () => {
  const lines = summarize({ todos: [{ id: 'a' }, { id: 'b' }], readLater: [], notes: 'x' }, { todos: [{ id: 'a' }] });
  assert.deepEqual(lines.map((l) => [l.text, l.added]), [['2 to-dos', 1], ['notes', 1]]);
});

test('parseBackup rejects junk and files from newer versions', () => {
  assert.throws(() => parseBackup('{oops'), /isn’t a Homebase backup/);
  assert.throws(() => parseBackup('{"app":"other","data":{}}'), /isn’t a Homebase backup/);
  assert.throws(() => parseBackup(JSON.stringify({ app: 'homebase', schemaVersion: SCHEMA_VERSION + 1, data: {} })), /newer Homebase/);
  const ok = parseBackup(JSON.stringify({ app: 'homebase', schemaVersion: 1, data: { todos: [] } }));
  assert.equal(ok.data.schemaVersion, SCHEMA_VERSION);
});
