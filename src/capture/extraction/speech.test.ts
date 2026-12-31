import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { DiveDraft } from '../contracts.ts';
import { createSiteMatcher } from '../../sites/match.ts';
import { applyPatch, createExtractor } from './index.ts';

const matcher = createSiteMatcher(JSON.parse(readFileSync(new URL('../../sites/sites.json', import.meta.url), 'utf8')));
function hear(text: string) {
  let draft: DiveDraft = {};
  createExtractor({
    today: '2026-12-31', matcher, getDraft: () => draft, model: async () => ({}),
    onError(error) { throw error; },
    onPatches(patches) { for (const p of patches) draft = applyPatch(draft, p, new Set()).draft; },
  }).push({ id: 'p', text, isFinal: true, words: text.split(' ').map((word, i) => ({ id: String(i), text: word })) });
  return draft;
}

test('read measurements from everyday speech', () => {
  const both = hear('forty five minutes at twenty two meters');
  assert.equal(both.durationMinutes, 45);
  assert.deepEqual(both.maxDepth, { value: 22, unit: 'meters' });
  const air = hear('Went in with 200 bar and came out with 40.');
  assert.equal(air.startPressure?.value, 200);
  assert.equal(air.endPressure?.value, 40);
  assert.equal(hear('Air was 30 degrees but the water was only 16.').waterTemperature?.value, 16);
  assert.equal(hear('Just dove Blue Corner in Palau, hit 28 meters.').maxDepth?.value, 28);
  assert.equal(hear('Max depth was 28 meters, then we went to 15 meters.').maxDepth?.value, 28);
  assert.equal(hear('Came up with 50 bar left after 47 minutes.').durationMinutes, 47);
  const gas = hear('Air went from 195 bar down to 55 bar.');
  assert.deepEqual([gas.startPressure?.value, gas.endPressure?.value], [195, 55]);
  for (const rest of ['water was 28 degrees.', 'viz was 20 meters.', 'current was pretty strong.'])
    assert.equal(hear('Dove Richelieu Rock, ' + rest).location, 'Thailand', rest);
  assert.equal(hear('We dove Twilight Reef in Turks and Caicos with Ben.').location, 'Turks And Caicos');
  assert.equal(hear('We dove Banana Ledge, great dive').siteName, 'Banana Ledge');
  assert.equal(hear('We dove Banana Ledge in Freedonia.').location, 'Freedonia');
  const entry = hear('I jumped in at 200 bar and finished on 55 bar.');
  assert.deepEqual([entry.siteName, entry.startPressure?.value, entry.endPressure?.value], [undefined, 200, 55]);
  assert.equal(hear('I jumped in at two hundred bar and finished on fifty five bar.').siteName, undefined);
  const full = hear('Tank was full at 200 bar when I splashed, ended the dive on 60 bar.');
  assert.deepEqual([full.startPressure?.value, full.endPressure?.value], [200, 60]);
  assert.equal(hear('Splashed with 3000 psi and exited with 800 psi.').startPressure?.value, 3000);
  assert.equal(hear('We stayed down 45 minutes and got back on the boat.').durationMinutes, 45);
  assert.equal(hear('Dove Richelieu Rock, could barely see 5 meters.').siteName, 'Richelieu Rock');
  assert.equal(hear('Water temp was 24 degrees Celsius, actually 78 degrees.').waterTemperature?.unit, 'fahrenheit');
  assert.equal(hear('Went down to 25 meters on the reef.').maxDepth?.value, 25);
  assert.equal(hear('Hit 28 meters along the wall.').maxDepth?.value, 28);
  assert.equal(hear('Could barely see 5 meters in front of me.').visibility?.value, 5);
  assert.equal(hear('Yongala dive done, 27 meters.').siteName, 'SS Yongala');
  assert.equal(hear('Dove with my wife at Salt Pier in Bonaire.').siteName, 'Salt Pier');
  assert.equal(hear('My brother and I dove Little Brother in Egypt.').siteName, 'Little Brother');
});

test('leave out readings that are not from this dive', () => {
  for (const text of ['My regulator is good to 50 meters.', 'The boat has 200 bar tanks.', 'My torch lasts 50 minutes.',
    'The manual says max 40 meters.', 'We rented a scooter for 40 minutes.', 'We saw the first turtle at 12 meters.',
    'It gets down to 10 degrees in winter.', 'We need to work on our buoyancy.', 'Our hotel is near Blue Corner.',
    'My 5mm wetsuit is only good down to 20 degrees.', 'I think 18 degrees is too cold for a shorty.',
    'We spent 25 minutes setting up cameras on the deck.', 'I prefer turning the dive around 100 bar.',
    'Most days this bay gets maybe 15 meters of visibility.', 'The wreck lies at 34 meters.',
    'We paused at 5 meters for a 3 minute safety stop before surfacing.',
    'We were late by 20 minutes.', 'We drove past Salt Pier.', 'We surfaced an hour ago.'])
    assert.deepEqual(hear(text), {}, text);
});
