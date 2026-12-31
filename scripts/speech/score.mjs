// node scripts/speech/score.mjs [absolute path to dev.tsv]
// Each fixture is a transcript followed by zero or more |<field code><value> facts.
import { readFileSync } from 'node:fs';
import { createSiteMatcher } from '../../src/sites/match.ts';
import { createExtractor, applyPatch } from '../../src/capture/extraction/index.ts';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').trim().split('\n');
const sites = JSON.parse(read('../../src/sites/sites.json').join('\n'));
const matcher = createSiteMatcher(sites);
const fields = {
  s:'siteName', l:'location', r:'date', d:'maxDepth', a:'averageDepth', u:'durationMinutes',
  v:'visibility', m:'marineLife', e:'exposureSuit', w:'weight', o:'oxygenPercent',
  t:'waterTemperature', b:'startPressure', f:'endPressure', p:'buddies', y:'diveTypes',
};
const units = { d:'meters', a:'meters', v:'meters', b:'bar', f:'bar', t:'celsius', w:'kilograms' };

async function extract(text) {
  let draft = {};
  const extractor = createExtractor({
    matcher, today:'2026-12-31', model:async () => ({}), getDraft:() => draft,
    onError(error) { throw error; },
    onPatches(patches) {
      for (const patch of patches) draft = applyPatch(draft, patch, new Set()).draft;
    },
  });
  const words = text.split(' ').map((text,i) => ({text,id:String(i)}));
  extractor.push({id:'1',text,isFinal:true,words});
  await extractor.idle();
  return Object.entries(draft).flatMap(([field,value]) => [value].flat().map(v => {
    const code = Object.keys(fields).find(k => fields[k] === field);
    return code + (units[code] && v.unit === units[code] ? v.value : v);
  }));
}

for (const file of ['casual.txt','traps.txt','frozen.txt','frozen-traps.txt']) {
  let total = 0, right = 0, falseFacts = 0;
  for (const row of read(file)) {
    const [text,...facts] = row.split('|');
    const actual = await extract(text);
    total += facts.length;
    const miss = facts.filter(x => !actual.includes(x));
    right += facts.length - miss.length;
    // Allow the catalogue's default location when the speaker gave only a site.
    const site = sites.find(x => facts.includes('s' + x.name));
    const inferred = site && !facts.some(f => f.startsWith('l'))
      ? 'l' + [site.area,site.country].filter(Boolean).join(', ') : undefined;
    const extra = actual.filter(x => !facts.includes(x) && x !== inferred);
    falseFacts += extra.length;
    if (miss.length || extra.length) console.log(text, miss, extra);
  }
  console.log(file, {total,right,falseFacts});
}

if (process.argv[2]) {
  const rows = read(process.argv[2]).slice(1);
  let right = 0, wrong = 0, top = 0, ms = 0;
  for (const row of rows) {
    const [name,,,,heard] = row.split('\t');
    const words = heard.split(/\s+/);
    const start = performance.now();
    const m = matcher.find(words,{past:[]});
    ms += performance.now() - start;
    if (m?.confident) {
      if (m.candidates[0].siteName === name) right++;
      else { wrong++; console.log(heard,m.candidates[0].siteName); }
    }
    if (m?.candidates.slice(0,3).some(x => x.siteName === name)) top++;
  }
  console.log(rows.length, {right,wrong,top,mean:ms / rows.length});
}

const segment = 'Today we explored Salt Pier in Bonaire at 24 meters for 48 minutes 26 degrees';
const start = performance.now();
for (let i = 0; i < 500; i++) await extract(segment);
console.log('Mean extraction ms', (performance.now()-start)/500);
