import test from 'node:test';
import assert from 'node:assert/strict';
import { isNightTime, resolveIsDark } from './theme';

test('isNightTime returns true for night hours', () => {
  assert.equal(isNightTime(0), true);
  assert.equal(isNightTime(5), true);
  assert.equal(isNightTime(18), true);
  assert.equal(isNightTime(23), true);
});

test('isNightTime returns false for day hours', () => {
  assert.equal(isNightTime(6), false);
  assert.equal(isNightTime(12), false);
  assert.equal(isNightTime(17), false);
});

test('resolveIsDark respects manual mode overrides', () => {
  assert.equal(resolveIsDark('dark', 12), true); // forced dark during day
  assert.equal(resolveIsDark('light', 22), false); // forced light during night
});

test('resolveIsDark follows time in auto mode', () => {
  assert.equal(resolveIsDark('auto', 14), false); // day -> light
  assert.equal(resolveIsDark('auto', 20), true); // night -> dark
});
