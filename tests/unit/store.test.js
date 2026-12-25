import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSite, hostOf, fmtDuration, isValid, isWebUrl } from '../../lib/store.js';

test('normalizeSite turns anything you might type into a bare site', () => {
  assert.equal(normalizeSite('YouTube.com'), 'youtube.com');
  assert.equal(normalizeSite('https://www.reddit.com/r/all'), 'reddit.com');
  assert.equal(normalizeSite('  m.facebook.com  '), 'm.facebook.com');
  assert.equal(normalizeSite(''), '');
});

test('hostOf drops www and survives junk', () => {
  assert.equal(hostOf('https://www.example.com/a?b'), 'example.com');
  assert.equal(hostOf('not a url'), '');
});

test('isWebUrl accepts only http(s)', () => {
  assert.ok(isWebUrl('https://a.com'));
  assert.ok(!isWebUrl('chrome://newtab'));
  assert.ok(!isWebUrl(undefined));
});

test('fmtDuration', () => {
  assert.equal(fmtDuration(20e3), '<1m');
  assert.equal(fmtDuration(52 * 60e3), '52m');
  assert.equal(fmtDuration(60 * 60e3), '1h');
  assert.equal(fmtDuration(64 * 60e3), '1h 4m');
});

test('isValid checks the kind of value each key holds', () => {
  assert.ok(isValid('todos', []));
  assert.ok(!isValid('todos', {}));
  assert.ok(!isValid('notes', 42));
  assert.ok(isValid('weather', null));
  assert.ok(isValid('weather', { kind: 'rain' }));
  assert.ok(isValid('todoProject', 'work'), 'a null default accepts any kind of value');
  assert.ok(!isValid('openOnStartup', 'yes'));
  assert.ok(isValid('somethingUnknown', 'anything'));
});
