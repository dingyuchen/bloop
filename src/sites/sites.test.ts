import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { DiveSite } from './contracts.ts';

test('offline dive site catalogue', () => {
  const file = readFileSync('src/sites/sites.json');
  assert.ok(file.length < 2_000_000);
  const sites: DiveSite[] = JSON.parse(file.toString());
  assert.ok(sites.length > 4000);
  assert.equal(new Set(sites.map(s => s.id)).size, sites.length);
  for (const { id, name, country, latitude, longitude } of sites) {
    assert.ok(id.trim() && name.trim() && country.trim(), id);
    assert.equal(latitude === null, longitude === null);
    if (latitude !== null && longitude !== null) {
      assert.ok(Number.isFinite(latitude) && Math.abs(latitude) <= 90, id);
      assert.ok(Number.isFinite(longitude) && Math.abs(longitude) <= 180, id);
    }
  }
});

test('offline catalogue keeps useful names, regions and aliases', () => {
  const sites: DiveSite[] = JSON.parse(readFileSync('src/sites/sites.json', 'utf8'));
  function site(country: string, name: string) {
    const matches = sites.filter(s => s.country === country && s.name === name);
    assert.equal(matches.length, 1, name);
    return matches[0];
  }
  assert.equal(site('Palau', 'Blue Corner').area, null);
  assert.equal(site('Iceland', 'Silfra').area, 'Thingvellir');
  assert.equal(site('Mexico', 'Santa Rosa Wall').area, 'Cozumel');
  assert.equal(site('Mexico', 'Columbia Wall').area, 'Cozumel');
  assert.ok(site('Egypt', 'Sunsplash Housereef').aliases.includes('سنسبلاش هاوس ريف'));
  assert.ok(site('Thailand', 'Koh Bon').places.includes('Ko Bon'));
  assert.ok(site('United States', 'USCGC Duane').aliases.includes('The Duane'));
  assert.equal(site('South Africa', 'Lonehill Reef').latitude, null);
  assert.equal(sites.filter(s => /^elphinstone( reef)?$/i.test(s.name)).length, 1);
  for (const { name, aliases, area, country, places } of sites) {
    assert.doesNotMatch(name, /^(?:diving in |dive site$|diving spot$|cave$|exit \d+$|سنسبلاش هاوس ريف$)/i);
    const names = [name, ...aliases].map(n => n.toLowerCase());
    assert.equal(new Set(names).size, names.length, name);
    assert.notEqual(area, country);
    assert.ok(places.every(p => p !== area && p !== country), name);
  }
});
