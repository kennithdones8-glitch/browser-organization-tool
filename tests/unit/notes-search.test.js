import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagsOf, noteName, sortNotes, makeNote, appendLine } from '../../lib/notes.js';
import { rank, scoreItem, queryWords } from '../../lib/search.js';

test('tags are #words, lowercased, once each', () => {
  assert.deepEqual(tagsOf('Soup #Recipes and #work-trip, again #recipes'), ['recipes', 'work-trip']);
  assert.deepEqual(tagsOf('Issue#42 and C# and ##'), [], 'not in the middle of a word, and not bare');
  assert.deepEqual(tagsOf('(#café) #2027'), ['café', '2027']);
  assert.deepEqual(tagsOf(''), []);
});

test('note names, order, new notes', () => {
  assert.equal(noteName({ title: ' Trip ', body: 'x' }), 'Trip');
  assert.equal(noteName({ title: '', body: '\n\n# Groceries\neggs' }), 'Groceries');
  assert.equal(noteName({ body: '' }), 'Untitled');
  const order = sortNotes([{ id: 'a', pinned: false, updated: 3 }, { id: 'b', pinned: true, updated: 1 }, { id: 'c', pinned: false, updated: 9 }]);
  assert.deepEqual(order.map((n) => n.id), ['b', 'c', 'a']);
  const n = makeNote({ title: 'Ideas', body: 'a #b', now: 5 });
  assert.deepEqual([n.tags, n.created, n.updated, n.pinned], [['b'], 5, 5, false]);
  assert.notEqual(makeNote().id, makeNote().id);
  assert.equal(appendLine('one\n\n', 'two'), 'one\ntwo');
  assert.equal(appendLine('  ', 'two'), 'two');
});

test('search needs every word, in any order', () => {
  const words = queryWords('Trip  BUDGET');
  assert.deepEqual(words, ['trip', 'budget']);
  assert.ok(scoreItem({ title: 'Budget for the trip' }, words) > 0);
  assert.equal(scoreItem({ title: 'Trip ideas' }, words), 0);
  assert.ok(scoreItem({ title: 'Trip', fields: ['budget is $400'] }, words) > 0, 'words can be in different fields');
});

test('titles and word starts rank first', () => {
  const items = [
    { kind: 'Note', title: 'Groceries', fields: ['soup recipe'] },
    { kind: 'Saved', title: 'Best soup recipes' },
    { kind: 'Tab', title: 'Recipes: soup' },
  ];
  assert.deepEqual(rank(items, 'recipe').map((i) => i.title), ['Recipes: soup', 'Best soup recipes', 'Groceries']);
  assert.deepEqual(rank([{ kind: 'A', title: 'unsoupy' }, { kind: 'A', title: 'soup' }], 'soup').map((i) => i.title), ['soup', 'unsoupy']);
});

test('tags, weights and limits', () => {
  const items = [{ kind: 'Note', title: 'x', fields: ['#food #work'] }, { kind: 'Saved', title: 'y', fields: ['#foodie'] }, { kind: 'Task', title: 'z' }];
  assert.deepEqual(rank(items, '#food').map((i) => i.title), ['x', 'y']);
  const many = Array.from({ length: 10 }, (_, i) => ({ kind: 'Tab', title: `page ${i}` }));
  assert.equal(rank(many, 'page').length, 4, 'four of each kind at most');
  assert.equal(rank(many, 'page', { perKind: 20, limit: 6 }).length, 6);
  assert.deepEqual(rank([{ kind: 'A', title: 'a b', weight: 0.5 }, { kind: 'B', title: 'a b' }], 'a').map((i) => i.kind), ['B', 'A']);
  assert.deepEqual(rank(items, '   '), []);
});
