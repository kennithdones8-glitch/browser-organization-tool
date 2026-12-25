import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLayout, movePanel, placePanel, hidePanel, showPanel, DEFAULT_LAYOUT, PANELS } from '../../lib/layout.js';
import { seasonOf, seasonize, skyState } from '../../lib/sky-time.js';

const all = (l) => [...l.columns.flat(), ...l.hidden].sort();

test('any stored layout becomes a safe one', () => {
  assert.deepEqual(normalizeLayout(null), DEFAULT_LAYOUT);
  assert.deepEqual(normalizeLayout({ columns: 'junk' }), DEFAULT_LAYOUT);
  const odd = normalizeLayout({ columns: [['time', 'time', 'nope'], ['todo']], hidden: ['notes', 'todo'] });
  assert.deepEqual(all(odd), Object.keys(PANELS).sort(), 'every panel exactly once');
  assert.deepEqual(odd.columns[0].slice(0, 1), ['time']);
  assert.deepEqual(odd.hidden, ['notes']);
  assert.equal(odd.columns.length, 3);
});

test('moving panels with the arrows', () => {
  let l = normalizeLayout(null);
  l = movePanel(l, 'notes', 'up');
  assert.deepEqual(l.columns[0], ['notes', 'todo']);
  assert.deepEqual(movePanel(l, 'notes', 'up'), l, 'already at the top');
  l = movePanel(l, 'time', 'right');
  assert.deepEqual(l.columns[2], ['focus', 'time', 'channel'], 'no column further right');
  l = movePanel(l, 'focus', 'left');
  assert.deepEqual(l.columns[1], ['focus', 'tabs', 'snoozed', 'read']);
  assert.deepEqual(l.columns[2], ['time', 'channel']);
  assert.deepEqual(all(l), Object.keys(PANELS).sort());
});

test('dragging, hiding and showing', () => {
  let l = normalizeLayout(null);
  l = placePanel(l, 'todo', 0, 2); // to the bottom of its own column
  assert.deepEqual(l.columns[0], ['notes', 'todo']);
  l = placePanel(l, 'todo', 2, 0);
  assert.deepEqual(l.columns[2], ['todo', 'focus', 'time', 'channel']);
  l = hidePanel(l, 'snoozed');
  assert.deepEqual([l.columns[1], l.hidden], [['tabs', 'read'], ['snoozed']]);
  l = hidePanel(l, 'notes');
  l = showPanel(l, 'snoozed'); // goes to the shortest column (now the first)
  assert.deepEqual(l.columns[0], ['snoozed']);
  assert.deepEqual(l.hidden, ['notes']);
  l = placePanel(l, 'notes', 1, 1); // dragging a hidden panel back in
  assert.deepEqual([l.columns[1], l.hidden], [['tabs', 'notes', 'read'], []]);
  assert.deepEqual(all(l), Object.keys(PANELS).sort());
});

test('seasons from the date, flipped in the south', () => {
  assert.equal(seasonOf(new Date(2026, 11, 25)), 'winter');
  assert.equal(seasonOf(new Date(2026, 2, 1)), 'spring');
  assert.equal(seasonOf(new Date(2026, 6, 4)), 'summer');
  assert.equal(seasonOf(new Date(2026, 9, 31)), 'autumn');
  assert.equal(seasonOf(new Date(2026, 11, 25), true), 'summer');
  assert.equal(seasonOf(new Date(2026, 3, 10), true), 'autumn');
});

test('seasons recolor the land but keep night dark', () => {
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
  const day = skyState('day', new Date(2026, 6, 1, 12)).palette;
  const night = skyState('night', new Date(2026, 6, 1, 12)).palette;
  assert.equal(seasonize(day, 'summer').banks[0], day.banks[0], 'summer is the original look');
  const autumn = seasonize(day, 'autumn');
  assert.ok(autumn.leaf && Math.abs(lum(autumn.banks[0]) - lum(day.banks[0])) < 6, 'autumn changes hue, not brightness');
  const winter = seasonize(day, 'winter');
  assert.ok(lum(winter.meadow) > lum(day.meadow) + 40, 'snow on the ground by day');
  assert.equal(winter.fireflies, 0);
  assert.ok(lum(seasonize(night, 'winter').meadow) < 90, 'snow at night is still dim');
  const stormy = skyState('day', new Date(2026, 6, 1, 12), { kind: 'snow', intensity: 1, cloud: 1, wind: 0 }, 'winter');
  assert.equal(stormy.palette.season, 'winter', 'weather keeps the season');
});
