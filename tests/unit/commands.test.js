import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCommands } from '../../lib/commands.js';

const ids = (q, ctx) => matchCommands(q, ctx).map((c) => c.id);
const first = (q, ctx) => matchCommands(q, ctx)[0];

test('focus', () => {
  assert.deepEqual(first('focus').args, { minutes: 25 });
  assert.deepEqual(first('focus 50').args, { minutes: 50 });
  assert.deepEqual(first('start focus for 90 min').args, { minutes: 90 });
  assert.deepEqual(ids('stop focus'), [], 'only offered while focus is on');
  assert.deepEqual(ids('stop focus', { focusActive: true }), ['stopFocus']);
});

test('adding a task understands dates and projects', () => {
  const c = first('add Call mom tomorrow #home', { now: new Date(2026, 11, 25, 10) });
  assert.equal(c.id, 'add');
  assert.deepEqual(c.args, { text: 'Call mom', due: '2026-12-26', project: 'home', repeat: null });
  assert.match(c.hint, /Due tomorrow · #home/);
  assert.deepEqual(ids('add'), []);
});

test('limits', () => {
  assert.deepEqual(first('limit reddit.com 15').args, { domain: 'reddit.com', minutes: 15, block: false });
  assert.deepEqual(first('limit https://www.youtube.com 2h block').args, { domain: 'youtube.com', minutes: 120, block: true });
  assert.deepEqual(ids('limit nothing'), []);
});

test('everything else', () => {
  assert.deepEqual(first('save window Trip').args, { name: 'Trip' });
  assert.deepEqual(ids('save the date'), [], '"save" followed by other words is just a search');
  assert.equal(first('dups').id, 'dups');
  assert.equal(first('group tabs').id, 'group');
  assert.deepEqual(first('sunrise').args, { mode: 'dawn' });
  assert.deepEqual(first('note buy stamps').args, { text: 'buy stamps' });
  assert.equal(first('back up').id, 'backup');
  const sessions = [{ id: 's1', name: 'Trip planning', tabs: [1, 2, 3] }];
  assert.deepEqual(first('open trip', { sessions }).args, { id: 's1' });
  assert.deepEqual(ids('open nothing', { sessions }), []);
});

test('help, and suggestions while typing', () => {
  assert.ok(matchCommands('help').length >= 10);
  assert.ok(matchCommands('help').every((c) => c.id === 'help' && c.args.fill));
  assert.deepEqual(matchCommands('foc').map((c) => c.args.fill), ['focus 50']);
  assert.deepEqual(ids('youtube'), [], 'ordinary searches get no commands');
  assert.deepEqual(ids(''), []);
});
