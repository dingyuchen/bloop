import assert from 'node:assert/strict';
import { test } from 'node:test';
import sites from '../sites/sites.json' with { type: 'json' };
import type { DiveSite } from '../sites/contracts.ts';
import { createSiteMatcher } from '../sites/match.ts';
import { resolveSite } from '../sites/mention.ts';
import { spokenSite } from './fieldSpeech.ts';

const matcher = createSiteMatcher(sites as DiveSite[]);
const say = (text: string, location?: string) => spokenSite(text, { past: [], location }, matcher);

test('changing the site by voice', () => {
  assert.deepEqual(say('Salt Pier', 'Cozumel, Mexico'), { siteName: 'Salt Pier', location: 'Bonaire', suggestions: undefined });
  assert.equal(say('hilma hooker', 'Bonaire')?.siteName, 'Hilma Hooker');
  const secret = say('Secret garden seven', 'Bali, Indonesia');
  assert.equal(secret?.siteName, 'Secret Garden Seven');
  assert.equal(secret?.location, undefined);
});

test('an unlisted name is not split into a site and a place', () => {
  for (const name of ['Secret Garden Seven', 'Old Jetty Left Side', 'Twin Towers Wreck Two', 'Three Sisters Pinnacle East']) {
    const heard = `So yesterday we dove ${name.toLowerCase()}`.split(' ');
    const found = resolveSite(heard, { past: [] }, matcher);
    assert.equal(found?.siteName, name);
    assert.equal(found?.location, undefined);
  }
  const both = resolveSite('We dove old jetty left side in Bali'.split(' '), { past: [] }, matcher);
  assert.equal(both?.siteName, 'Old Jetty Left Side');
  assert.equal(both?.location, 'Bali, Indonesia');
});

test('typing finds names by their letters, with the place', () => {
  const names = (text: string, location?: string) => matcher.search(text, { past: [], location }, 6);
  assert.equal(names('richelieu', 'Palau')[0].siteName, 'Richelieu Rock');
  assert.equal(names('richelieu', 'Palau')[0].location, 'Thailand');
  const holes = names('blue hole');
  assert.ok(holes.length > 3 && holes.every(h => h.location));
  assert.equal(names('faroud')[0].siteName, 'Um El Faroud');
  assert.equal(matcher.search('kenji', { past: [{ siteName: 'Kenji’s Corner' }] })[0].siteName, 'Kenji’s Corner');
});
