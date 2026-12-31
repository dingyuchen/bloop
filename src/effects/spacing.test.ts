/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';

import { fitSpacing } from './spacing.ts';

test('Blue Corner retains its base tracking plus the measured correction', () => {
  const fitted = fitSpacing(-0.6, 170, 184, 11);
  assert.equal(184 + 11 * (fitted + 0.6), 170);
});

test('tracking expands short runs and leaves empty or matching runs alone', () => {
  assert.equal(fitSpacing(0, 52, 50, 5), 0.4);
  assert.equal(fitSpacing(-0.3, 80, 80, 9), -0.3);
  assert.equal(fitSpacing(0, 10, 0, 0), 0);
});
