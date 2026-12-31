import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionReducer as step, phrase, recordPhrase, transcriptDisplay, playDemo } from './session.ts';

test('review waits for finishing, failed saves allow retry', () => {
  const active = step('preparing', 'ready');
  assert.equal(active, 'listening');
  assert.equal(step(active, 'save'), active);
  const finishing = step(active, 'finish');
  assert.equal(finishing, 'finishing');
  assert.equal(step(finishing, 'fail'), finishing);
  assert.equal(step(finishing, 'ready'), finishing);
  const review = step(finishing, 'review');
  assert.equal(review, 'reviewing');
  assert.equal(step(review, 'save'), 'saving');
  assert.equal(step('saving', 'saveFailed'), review);
});

test('speech failures allow typing or direct finish', () => {
  assert.equal(step('preparing', 'fail'), 'error');
  assert.equal(step('error', 'ready'), 'listening');
  assert.equal(step('error', 'finish'), 'finishing');
  assert.equal(step('reviewing', 'ready'), 'reviewing');
});

test('typed and scripted words keep punctuation and stable ids', () => {
  assert.deepEqual(phrase('a', '  Blue   Corner.', true).words, [
    { id: 'a:0', text: 'Blue' }, { id: 'a:1', text: 'Corner.' },
  ]);
});

test('empty finals retract provisional words and repeated finals are ignored', () => {
  const all = new Map();
  recordPhrase(all, phrase('a', 'maybe', false));
  recordPhrase(all, phrase('a', '', true));
  assert.equal(all.size, 0);
  recordPhrase(all, phrase('b', 'reef', true));
  assert.equal(recordPhrase(all, phrase('b', 'reef', true)), false);
});

test('demo emits provisional words before seven final phrases, then finishes', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events: ReturnType<typeof phrase>[] = [];
  let done = false;
  const stop = playDemo(part => events.push(part), () => { done = true; });
  t.mock.timers.tick(499);
  assert.equal(events.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(events[0], phrase('demo0', 'So', false));
  t.mock.timers.tick(30000);
  assert.equal(events.filter(p => p.isFinal).length, 7);
  assert.equal(events.at(-1)?.text, 'Strong current on the hook.');
  assert.equal(done, true);
  stop();
});

test('retry re-enters preparation only after failure', () => {
  assert.equal(step('error', 'retry'), 'preparing');
  assert.equal(step('finishing', 'retry'), 'finishing');
});

test('overlapping launches hold the displayed source and prune consumed ids', () => {
  const display = transcriptDisplay();
  const parts = ['a','b','c','d','e'].map(id => phrase(id, id, true));
  display.update(parts.slice(0, 1));
  const release = display.hold(), last = display.hold();
  display.consume(['a:0']);
  display.update(parts);
  release();
  assert.equal(display.read().recent[0].id, 'a');
  assert.ok(display.read().consumed.has('a:0'));
  last();
  assert.equal(display.read().recent[0].id, 'b');
  assert.equal(display.read().consumed.size, 0);
});
