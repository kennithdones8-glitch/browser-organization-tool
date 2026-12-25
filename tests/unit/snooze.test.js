// Snooze times in a fixed time zone, including across a daylight-saving change.
process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { wakeTime, snoozeOptions, fmtWake } = await import('../../lib/snooze.js');

const at = (s) => new Date(s); // local time in New York
const local = (ts) => { const d = new Date(ts); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; };

test('relative presets are exact durations', () => {
  const now = at('2026-06-10T10:15:00');
  assert.equal(wakeTime('hour', now) - now, 3600e3);
  assert.equal(wakeTime('later', now) - now, 3 * 3600e3);
});

test('fixed presets land on the right local time', () => {
  const wed = at('2026-06-10T10:15:00'); // a Wednesday
  assert.deepEqual(local(wakeTime('evening', wed)), [2026, 6, 10, 19, 0]);
  assert.deepEqual(local(wakeTime('tomorrow', wed)), [2026, 6, 11, 9, 0]);
  assert.deepEqual(local(wakeTime('weekend', wed)), [2026, 6, 13, 9, 0]); // Saturday
  assert.deepEqual(local(wakeTime('week', wed)), [2026, 6, 15, 9, 0]); // Monday
});

test('across the spring-forward night it is still 9:00 local', () => {
  const sat = at('2026-03-07T22:00:00'); // clocks go forward early Sunday 8 March
  const tomorrow = wakeTime('tomorrow', sat);
  assert.deepEqual(local(tomorrow), [2026, 3, 8, 9, 0]);
  assert.equal(tomorrow - sat, 10 * 3600e3); // one hour shorter than usual
  assert.deepEqual(local(wakeTime('week', sat)), [2026, 3, 9, 9, 0]);
  assert.match(fmtWake(tomorrow, sat), /^Tomorrow, /);
});

test('across the fall-back night too', () => {
  const sat = at('2026-10-31T22:00:00'); // clocks go back early Sunday 1 November
  assert.deepEqual(local(wakeTime('tomorrow', sat)), [2026, 11, 1, 9, 0]);
  assert.match(fmtWake(wakeTime('tomorrow', sat), sat), /^Tomorrow, /);
});

test('options hide what has passed and never repeat a time', () => {
  const lateSunday = at('2026-06-14T20:00:00');
  const keys = snoozeOptions(lateSunday).map((o) => o.key);
  assert.ok(!keys.includes('later') && !keys.includes('evening') && !keys.includes('weekend'));
  assert.deepEqual(keys, ['hour', 'tomorrow']); // on Sunday "next week" is tomorrow, shown once
  const ats = snoozeOptions(at('2026-06-10T08:00:00')).map((o) => o.at);
  assert.equal(new Set(ats).size, ats.length);
});
