/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';

import { callbacks, lifetime } from './lifecycle.ts';
import { waveOffset } from './wave.ts';

test('waterline matches the reference in points and seconds', () => {
  const expected = 3 * Math.sin(2.1 + 3.4) + 2 * Math.sin(4.7 - 5.2)
    + 1.2 * Math.sin(9.3 + 8.2);
  assert.ok(Math.abs(waveOffset(100, 2, 1.6) - 1.6 * expected) < 1e-10);
  assert.ok(waveOffset(120, 8, 0) === 0);
});

for (const early of [true, false]) {
  test(`flush ${early ? 'before' : 'after'} arrival tolerates queued animation callbacks`, () => {
    const calls: string[] = [];
    const events = callbacks({
      onArrive: () => calls.push('arrive'),
      onLand: () => calls.push('land'),
    });
    if (!early) events.arrive();
    events.land();
    events.arrive();
    events.land();
    assert.deepEqual(calls, ['arrive', 'land']);
  });
}

test('textures survive until removal, unmount and frame drain in any order', () => {
  for (const order of ['never mounted', 'retire first', 'cleanup first']) {
    const frames: (() => void)[] = [];
    let disposed = 0;
    const resource = lifetime(fn => frames.push(fn), () => disposed++);
    const cleanup = order === 'never mounted' ? undefined : resource.mount();
    if (order === 'cleanup first') cleanup?.();
    resource.retire();
    if (order === 'retire first') {
      assert.equal(frames.length, 0);
      cleanup?.();
    }
    assert.equal(disposed, 0);
    resource.retire();
    frames.forEach(fn => fn());
    assert.equal(disposed, 1);
  }
});
