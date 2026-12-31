import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInput, visibleCount } from './fields.ts';

test('measurements retain units and allow signed temperature', () => {
  assert.deepEqual(parseInput('waterTemperature', '-1,5', 'celsius'), { value: -1.5, unit: 'celsius' });
  assert.deepEqual(parseInput('maxDepth', '92', 'feet'), { value: 92, unit: 'feet' });
  assert.throws(() => parseInput('maxDepth', '-2', 'meters'));
  assert.throws(() => parseInput('oxygenPercent', '101'));
  assert.throws(() => parseInput('durationMinutes', '2min'));
});
test('date and time require valid local values', () => {
  assert.throws(() => parseInput('date', '2025-02-29'));
  assert.equal(parseInput('date', '2024-02-29'), '2024-02-29');
  assert.throws(() => parseInput('startTime', '24:10'));
});
test('lists trim, clear and validate types', () => {
  assert.deepEqual(parseInput('buddies', ' Ana, Max '), ['Ana', 'Max']);
  assert.equal(parseInput('buddies', ''), undefined);
  assert.throws(() => parseInput('diveTypes', 'unknown'));
});

test('capture fits whole items and reserves the remaining count only on overflow', () => {
  const widths = [40, 50, 60];
  const badges = [20, 21, 22];
  assert.equal(visibleCount(170, widths, badges, 10), 3);
  assert.equal(visibleCount(130, widths, badges, 10), 2);
  assert.equal(visibleCount(129, widths, badges, 10), 1);
  assert.equal(visibleCount(70, widths, badges, 10), 0);
  assert.equal(visibleCount(70, [100], [20], 10), 0);
});
