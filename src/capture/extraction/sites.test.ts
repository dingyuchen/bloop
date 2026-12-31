import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSiteMatcher } from '../../sites/match.ts';
import { spokenSite } from '../../logbook/fieldSpeech.ts';
import type { Suggestions } from '../../sites/mention.ts';
import type { DiveDraft, FieldId, FieldPatch } from '../contracts';
import { applyPatch, createExtractor } from './index.ts';

const matcher = createSiteMatcher([
  ['Um El Faroud','Malta'], ['Salt Pier','Bonaire'], ['Hilma Hooker','Bonaire'],
].map(([name,country]) => ({
  id:name, name, country, aliases:[], places:[], area:null, latitude:null, longitude:null,
})));

function session(model: (text: string) => Promise<DiveDraft> = async () => ({}), catalogue = matcher) {
  let draft: DiveDraft = {};
  const locked = new Set<FieldId>();
  let suggestions: Suggestions | undefined;
  const patches: FieldPatch[] = [];
  let serial = 0;
  const errors: Error[] = [];
  const extractor = createExtractor({
    matcher: catalogue, model, today:'2026-12-31', getDraft:()=>draft,
    onSuggestions: value => { suggestions = value; },
    onError: error => errors.push(error),
    onPatches(batch) {
      patches.push(...batch);
      for (const patch of batch) draft = applyPatch(draft,patch,locked).draft;
    },
  });
  return {
    locked, patches, get draft(){ return draft; }, get suggestions(){ return suggestions; },
    async say(text:string) {
      const words = text.split(' ').map((text,i)=>({text,id:String(i)}));
      extractor.push({text,words,id:String(++serial),isFinal:true});
      await extractor.idle();
      assert.deepEqual(errors,[]);
    },
  };
}

test('canonical first patch and spoken place survive model guesses', async () => {
  const s = session(async()=>({siteName:'Salt Pier',location:'Bonaire'}));
  const done = s.say('we dove a melfer out in Malta');
  assert.equal(s.patches[0].value,'Um El Faroud');
  assert.deepEqual(s.patches.map(p=>p.wordIds),[['2','3','4'],['6']]);
  await done;
  assert.deepEqual(s.draft,{siteName:'Um El Faroud',location:'Malta'});
});

test('uncertain name lasts until corrected, locked place stays put', async () => {
  const s = session();
  await s.say('we dove hill Mahuka');
  assert.equal(s.draft.siteName,'Hill Mahuka');
  await s.say('Air, 15 litre tank.');
  assert.equal(s.suggestions?.candidates[0].siteName,'Hilma Hooker');
  await s.say('we dove salt peer in bonaire');
  assert.equal(s.suggestions,undefined);
  assert.equal(s.draft.siteName,'Salt Pier');
  s.locked.add('location');
  await s.say('we dove a melfer out in Malta');
  assert.equal(s.draft.siteName,'Um El Faroud');
  assert.equal(s.draft.location,'Bonaire');
  s.locked.add('siteName');
  await s.say('we dove Salt Pier');
  assert.equal(s.draft.siteName,'Um El Faroud');
});

test('model and logbook voice use the same list, inferred place shares site evidence',async()=>{
  const s = session(async()=>({siteName:'a melfer out',location:'Malta'}));
  await s.say('the wreck from yesterday');
  assert.equal(s.draft.siteName,'Um El Faroud');
  assert.equal(spokenSite('change to salt peer in bonaire',{past:[]},matcher)?.siteName,'Salt Pier');
  const direct = session();
  await direct.say('we dove salt pier');
  assert.equal(direct.draft.location,'Bonaire');
  assert.deepEqual(direct.patches[0].wordIds,direct.patches[1].wordIds);
});

test('gas and local corrections produce only the stated facts',async()=>{
  const s = session();
  await s.say('Air, 15 litre tank.');
  await s.say('water temp 26, I mean 28 degrees, vis 20 meters');
  await s.say('We dove with Kenji, sorry, Koji.');
  assert.deepEqual(s.draft,{oxygenPercent:21,buddies:['Koji'],
    waterTemperature:{value:28,unit:'celsius'},visibility:{value:20,unit:'meters'}});
});

const catalogue = createSiteMatcher(JSON.parse(readFileSync('src/sites/sites.json', 'utf8')));
const ordinary = `
Big waves.
First dive of the day.
Diving conditions were great.
We put our gear in the van.
My ears hurt on the descent.
We checked the air in the shop.
I left my fins at the dock.
Bubbles came out of the valve.
Salt got in the zipper.
Water leaked into my mask.
The strap snapped on entry.
My computer died at depth.
The torch flickered in the cave.
Spare batteries stayed in the bag.
Sand stuck to the seals.
My regulator breathed hard at thirty meters.
I switched to the backup.
We rinsed everything in fresh water.
The tank rolled on deck.
A hose caught on the ladder.
My weights slid to one side.
I had trouble equalizing on the way down.
Pain returned in my left ear.
I felt pressure at five meters.
We paused on the line.
The ringing stopped on ascent.
My buddy signalled to go up.
I cleared both ears at last.
My sinuses ached in the cold.
Pressure eased on the surface.
The captain waited at the anchor.
We stayed on the boat.
The boat rocked in the swell.
Waves broke on the bow.
The engine stalled in the bay.
A rope tangled in the propeller.
Everyone sat in the shade.
We tied up at the pier.
The skipper steered to port.
I slept on the return trip.
The ladder swung in the chop.
Back on board by noon.
Rain started at lunch.
Wind picked up in the afternoon.
Clouds gathered on the horizon.
Sun came out at last.
Flat seas in the morning.
Fog rolled in at dawn.
It got cold on deck.
Visibility dropped in the rain.
Choppy water at the surface.
Strong winds from the west.
Lightning in the distance.
Dark clouds over the island.
Two turtles at the wall.
A grouper hid in the wreck.
Sharks circled at the point.
We followed a ray to the sand.
An octopus crawled on the wreck.
Fish gathered at the anchor.
The eel stayed in its hole.
A crab sat on the coral.
Jellyfish floated in the blue.
Dolphins played in the wake.
Barracuda cruised in the current.
No sharks at the cleaning station.
Mantas passed on the left.
Tiny shrimp in the anemone.
Saw a turtle at Blue Corner.
We visited the aquarium.
The aquarium looked crowded.
I met Ben at the shop.
My instructor waited on shore.
Our guide pointed to the reef.
The crew helped with the tanks.
My buddy stayed on my right.
Everyone smiled at the camera.
Kenji went diving at Salt Pier.
Sarah was at the dock.
The group split in two.
We were at the shop.
We were at the wall.
We were at the anchor.
I was at the aquarium.
Lunch on the beach.
Coffee in the van.
I ate rice at the market.
Sandwiches on deck.
We shared fruit on the boat.
Soup at the hotel.
Bananas in the cooler.
Water in the bottle tasted salty.
We stopped for dinner in Bali.
Breakfast at sunrise.
Tea on the way home.
I felt nervous at first.
Panic set in at depth.
Excited to get in.
I relaxed on the bottom.
We laughed at the bubbles.
I felt safe in the group.
Happy to be back.
Cold at the end.
Tired on the swim back.
I felt sick in the swell.
My hands shook on entry.
Three minutes at five meters.
Our safety stop was at six meters.
We hung on the line for three minutes.
I checked my gas at the stop.
We ascended to the safety stop.
The buoy tangled in the line.
My buddy deployed a bag at depth.
Long stop in the blue.
Low on air at the end.
We surfaced at noon.
I signalled okay on ascent.
Current pushed us to the east.
Strong current at the wall.
We drifted in the channel.
Surge in the shallows.
The tide turned at noon.
I kicked hard into the current.
We sheltered in the lee.
No current on the bottom.
The flow eased at depth.
We held on to the rope.
Current picked up on the wreck.
We practiced skills in the pool.
My first dive was amazing.
Our second dive was cancelled.
We did a dive briefing on deck.
The dive site was crowded.
We enrolled in a rescue course.
Navigation practice on the sand.
I lost my bearing in the dark.
Mask clearing at three meters.
The instructor demonstrated on shore.
I passed the exam in town.
We talked about diving in Egypt.
We took a taxi to the airport.
We arrived in Palau.
Flight delayed in Singapore.
We drove to the marina.
I stayed at a hotel in Malta.
We went to the shop.
We went to the aquarium.
Bags arrived on the ferry.
We booked tickets to Egypt.
Traffic on the road to the resort.
I left my passport in the van.
Photos at the wall.
We took pictures on the wreck.
The lens fogged in the housing.
My camera flooded at depth.
The flash reflected off the sand.
I filmed the turtle in the bay.
We reviewed photos on the boat.
The strobe failed on the second shot.
I forgot to turn on the camera.
Great light in the shallows.
Video came out too blue.
We zoomed in on the shark.
`.trim().split('\n');

test('ordinary narration neither supplies nor replaces a site or place', async () => {
  assert.ok(ordinary.length >= 150);
  const failures: string[] = [];
  const captured = session(undefined, catalogue);
  await captured.say('We dove Blue Corner in Palau.');
  for (const line of ordinary) {
    for (const text of [line, line.toLowerCase().replace(/[.,]/g, '')]) {
      const alone = session(undefined, catalogue);
      await alone.say(text);
      await captured.say(text);
      if (alone.draft.siteName || alone.draft.location ||
          captured.draft.siteName !== 'Blue Corner' || captured.draft.location !== 'Palau')
        failures.push(text);
    }
  }
  assert.deepEqual(failures, []);
});

test('generic voice edits keep the existing place, distinctive names can move it', async () => {
  const context = { location: 'Cayman Islands', past: [{ siteName: 'North Wall', location: 'Philippines' }] };
  for (const name of ['North Wall', 'Coral Reef', 'Drop Off', 'House Reef', 'Big Canyon']) {
    const s = session(undefined, catalogue);
    await s.say('We dove ' + name.toLowerCase());
    assert.equal(s.draft.siteName, name);
    assert.equal(s.draft.location, undefined);
    assert.equal(spokenSite(name, context, catalogue)?.location, undefined);
  }
  for (const name of ['Salt Pier', 'Hilma Hooker', 'Richelieu Rock'])
    assert.equal(spokenSite(name, context, catalogue)?.location, name === 'Richelieu Rock' ? 'Thailand' : 'Bonaire');
  assert.equal(spokenSite('North Wall in Egypt', context, catalogue)?.location, 'Egypt');
});

test('unlisted lists cannot replace an earlier site, explicit unlisted names can', async () => {
  const s = session(undefined, catalogue);
  await s.say('So yesterday we dove Blue Corner in Palau.');
  await s.say('Old Jetty Left Side, Bali, 45 minutes');
  assert.equal(s.draft.siteName, 'Blue Corner');
  assert.equal(s.draft.location, 'Palau');
  await s.say('we dove old jetty left side in Bali');
  assert.equal(s.draft.siteName, 'Old Jetty Left Side');
  assert.equal(s.draft.location, 'Bali, Indonesia');
});

test('bare listed names and corrections survive, guesses cannot overwrite a draft', async () => {
  const list = session(undefined, catalogue);
  await list.say('Jackson Reef, Tyran, 45 minutes');
  assert.equal(list.draft.siteName, 'Jackson Reef');
  const s = session(async () => ({siteName: 'Salt Pier', location: 'Bonaire'}), catalogue);
  await s.say('We dove Blue Corner in Palau.');
  await s.say('We put our gear in the van.');
  assert.equal(s.draft.siteName, 'Blue Corner');
  assert.equal(s.draft.location, 'Palau');
  await s.say('No, it was German Channel');
  assert.equal(s.draft.siteName, 'German Channel');
});

test('a distinctive site can follow a place across final phrases', async () => {
  const s = session(undefined, catalogue);
  await s.say('we dived in egypt');
  await s.say('It was the Carnatic.');
  assert.deepEqual(s.draft, { location: 'Egypt', siteName: 'Carnatic' });
});

test('unitless corrections follow the most recent measurement only', async () => {
  const s = session(undefined, catalogue);
  await s.say('down to thirty meters for forty two minutes');
  await s.say('actually forty five');
  assert.deepEqual(s.draft, { maxDepth: { value: 30, unit: 'meters' }, durationMinutes: 45 });
  await s.say('okay max depth twenty four meters');
  await s.say('no actually max depth was twenty six');
  assert.equal(s.draft.maxDepth?.value, 26);
  await s.say('no actually twenty seven');
  assert.equal(s.draft.maxDepth?.value, 27);
  await s.say('lovely dive');
  await s.say('sorry twenty eight');
  assert.equal(s.draft.maxDepth?.value, 27);
});

test('casual speech traps produce no draft facts', async () => {
  const traps = readFileSync(new URL('../../../scripts/speech/traps.txt', import.meta.url), 'utf8').trim().split('\n');
  assert.equal(traps.length, 100);
  for (const text of traps) {
    const s = session(undefined, catalogue);
    await s.say(text);
    assert.deepEqual(s.draft, {}, text);
  }
});

test('quantities retain evidence across unrelated clauses and free word order', async () => {
  const s = session();
  await s.say("They planned 40 meters but we logged 48 minutes at 23 meters");
  assert.deepEqual(s.draft, { durationMinutes: 48, maxDepth: { value: 23, unit: 'meters' } });
  assert.deepEqual(s.patches.map(p => p.wordIds), [['7', '8'], ['10', '11']]);
  const paired = session();
  await paired.say('23 meters 48 minutes');
  assert.deepEqual(paired.draft, s.draft);
});

test('pressure shorthand, stop exclusions and site offsets', async () => {
  const s = session();
  await s.say("We couldn't dive Salt Pier so we explored Hilma Hooker");
  assert.equal(s.draft.siteName, 'Hilma Hooker');
  assert.deepEqual(s.patches[0].wordIds, ['8', '9']);
  await s.say('I started on one ninety and finished on fifty bar');
  assert.deepEqual(s.draft.startPressure, { value: 190, unit: 'bar' });
  assert.deepEqual(s.draft.endPressure, { value: 50, unit: 'bar' });
  await s.say('I did 25 meters for 50 minutes with a safety stop at 5 meters for 3 minutes');
  assert.equal(s.draft.durationMinutes, 50);
  assert.equal(s.draft.maxDepth?.value, 25);
});
