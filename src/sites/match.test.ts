import { readFileSync } from 'node:fs';
import { resolveSite } from './mention.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSiteMatcher } from './match.ts';

const matcher = createSiteMatcher([
  ['Blue Hole', 'Belize'], ['Blue Hole', 'Egypt', 'Dahab'],
  ['Blue Corner', 'Palau'], ['German Channel', 'Palau'], ['Ulong Channel', 'Palau'],
  ['Barracuda Point', 'Malaysia'], ['Manta Point', 'Indonesia', 'Bali'],
  ['Salt Pier', 'Bonaire'], ['Hilma Hooker', 'Bonaire'], ['Punta Sur', 'Mexico', 'Cozumel'],
  ['Coral Bay', 'Australia'], ['Coral Garden', 'Indonesia', 'Bali'],
  ['Chumphon Pinnacle', 'Thailand', 'Koh Tao'], ['Um El Faroud', 'Malta'],
  ...['Blue', 'Green', 'Shark', 'North', 'South', 'Eagle', 'Red', 'Turtle'].flatMap(
    color => ['Wall', 'Rock', 'Reef', 'Bank', 'Island'].map(type => [color+' '+type, 'Egypt'])
  ),
].map(([name, country, area], i) => ({
  name, country, area: area ?? null, id: String(i), places: [], aliases: [],
  latitude: null, longitude: null,
})));
const empty = { past: [] };
const find = (text: string) => matcher.find(text.split(' '), empty);

test('recognition across word boundaries', () => {
  for (const [heard, name] of [
    ['we dove a melfer out in Malta', 'Um El Faroud'],
    ['chew upon pinnacle and kotal', 'Chumphon Pinnacle'],
    ['hill Mahuka', 'Hilma Hooker'],
    ['our second dive was a long channel in palau', 'Ulong Channel'],
    ['baraku the point', 'Barracuda Point'],
    ['salt, peer, and bonaire', 'Salt Pier'],
    ['Untasur, Kazumal', 'Punta Sur'],
  ]) assert.equal(find(heard)?.candidates[0].siteName, name, heard);
});

test('same name, different locations and spans', () => {
  const bare = find('Blue Hole')!;
  assert.equal(bare.candidates[0].location, null);
  assert.equal(bare.candidates[0].siteId, null);
  const full = find('we went to Blue Hole in Dahab for a dive')!;
  assert.deepEqual(full.siteSpan, [3, 5]);
  assert.deepEqual(full.locationSpan, [6, 7]);
  assert.equal(full.candidates[0].location, 'Dahab, Egypt');
  assert.ok(full.confident);
  assert.equal(find('blue hole in Belize')?.candidates[0].location, 'Belize');
  assert.equal(matcher.search('blue hole', { past: [], location: 'Dahab' })[0].location, 'Dahab, Egypt');
  assert.ok(!find('we dove Coral Bay in Bali')?.confident);
});

test('personal sites', () => {
  const context = { past: ['Secret Spot', 'Blue Corner', 'blue corner'].map(siteName => ({ siteName, location: 'Palau' })) };
  assert.equal(matcher.search('secret spot', context)[0].siteId, null);
  assert.equal(matcher.find(['diving', 'at', 'secret', 'spot'], context)?.candidates[0].siteName, 'Secret Spot');
});

test('reject generic, future and third-party sentences', () => {
  for (const phrase of ['early in the morning', 'the reef with Ben',
    'twice today', 'the wall', 'near shore', 'a rock', 'again',
    'late today', 'with a buddy', 'deep',
    'from a boat', 'a bay', 'at night', 'offshore', 'the pier', 'around noon']) {
    for (const cue of ['we dove', 'I dived', 'diving']) assert.equal(find(cue+' '+phrase), null);
  }
  for (const text of ['saw a turtle at the point', 'we want to dive Blue Hole tomorrow',
    'Kenji dived Blue Corner last year']) assert.equal(find(text), null);
});

test('place and name are independent', () => {
  for (const place of ['Kazumal', 'Cosamel']) {
    const r = find('We dove coral bay in ' + place)!;
    assert.equal(r.location, 'Cozumel, Mexico');
    assert.deepEqual(r.locationSpan, [5, 6]);
    assert.deepEqual(r.siteSpan, [2, 4]);
    assert.equal(r.confident, false);
    assert.equal(r.candidates[0]?.location ?? null, null);
  }
  for (const phrase of ['a wreck in Thailand', 'a cave in Malta', 'a point in Egypt', 'the channel in Palau', 'in Thailand']) {
    const r = find('we dove ' + phrase)!;
    assert.equal(r.siteSpan, null);
    assert.equal(r.location, phrase.split(' ').pop());
    assert.deepEqual(r.candidates, []);
  }
  assert.equal(find('we dove in Pulau')?.location, 'Palau');
  for (const phrase of ['Blue Hole', 'we dove Blue Corner in Atlantis']) {
    const r = find(phrase)!;
    assert.ok(r.confident);
    assert.equal(r.location, null);
    assert.equal(r.candidates[0].location, null);
  }
});

test('strong sound match supported by place or log', () => {
  const words = 'we dove a melfer out'.split(' ');
  for (const r of [find('we dove a melfer out in Malta'),
    matcher.find(words, { past: [], location: 'Malta' }),
    matcher.find(words, { past: [{ siteName: 'Um El Faroud' }] })]) {
    assert.equal(r?.candidates[0].siteName, 'Um El Faroud');
    assert.ok(r.confident);
  }
});

const negatives = [
  'Dropped in around 8:30, max depth 92 feet, 48 minutes.',
  'Max depth 24 meters', '48 minutes, average depth 18 meters', 'Water temperature 26 degrees',
  'We dove in the morning', 'We dove in December', 'I dived in a drysuit', 'We dove in the water',
  'Back on the boat by noon', 'Surface interval 90 minutes', 'We dove for an hour',
  'Nitrox 32, started at 200 bar', 'We dove on air', 'We dove on nitrox', 'Ended with 50 bar',
  'Saw a reef shark', 'Two turtles near the reef', 'Manta rays everywhere', 'Fish all around us',
  'My mask leaked', 'New fins worked well', 'Lost my torch', 'The regulator froze',
  'Strong current today', 'Calm seas', 'Wind from the north', 'Heavy rain all day',
  'Buddy was Kenji', 'Met Sarah on the boat', 'We travelled by ferry', 'Flight home tonight',
  'We dove with Ben', 'I dived twice today', 'We dove at 8:30', 'Boat left at sunrise',
];
test('ordinary dive logs', () => {
  assert.deepEqual(negatives.filter(text => find(text)), []);
});

test('distinctive words and numbered sites must agree independently', () => {
  const local = createSiteMatcher(['Abu Ramada', 'Ras Mohammed', 'Rocky West', 'Platform 2', 'USS Liberty'].map(name => ({
    name, country: 'Egypt', area: null, id: name, places: [], aliases: [], latitude: null, longitude: null,
  })));
  for (const name of ['Abu Hamra', 'Ras Mahara', 'Rocky East', 'Platform 1', 'USS Victory']) {
    assert.ok(!local.find(('we dove ' + name + ' in Egypt').split(' '), empty)?.confident, name);
  }
});

test('place spellings and unresolved candidate locations', () => {
  const local = createSiteMatcher([
    ['Castle Rock', 'Australia', 'Geelong'], ['Other', 'Australia', 'Exmouth'],
    ['Crystal Bay', 'Indonesia', 'Komodo'], ['Reef Two', 'Indonesia', 'Nusa Penida'],
    ['Reef Three', 'Egypt', 'Marsa Alam'],
  ].map(([name, country, area]) => ({
    name, country, area, id: name, places: [], aliases: [], latitude: null, longitude: null,
  })));
  for (const [heard, location] of [
    ['we dove in Xmouth', 'Exmouth, Australia'],
    ['we dove in Marza Allen', 'Marsa Alam, Egypt'],
    ['Crystal Bay and Noosa Penida', 'Nusa Penida, Indonesia'],
    ['Castle Rock, commodo', 'Komodo, Indonesia'],
  ]) {
    const r = local.find(heard.split(' '), empty);
    assert.equal(r?.location, location, heard);
    assert.equal(r?.candidates[0]?.location ?? null, null);
  }
});

test('log introductions and boundaries', () => {
  for (const [text, name] of [
    ['Salt Pier, garbled place, 45 minutes', 'Salt Pier'],
    ['Salt Peer, garbled place', 'Salt Pier'],
    ['Went diving with my instructor Marco at Blue Hole in Dahab this morning', 'Blue Hole'],
    ['We did two dives at Salt Pier', 'Salt Pier'],
    ['Today I went to the Blue Hole in Dahab', 'Blue Hole'],
    ['Second dive, Salt Pier', 'Salt Pier'],
    ['we were at Blue Corner', 'Blue Corner'],
    ['jumped in at Blue Corner', 'Blue Corner'],
    ['just finished diving Salt Pier', 'Salt Pier'],
  ]) assert.equal(find(text)?.candidates[0]?.siteName, name, text);
  const r = find('First dive was the Hilma Hooker, down to 30 meters');
  assert.deepEqual(r?.siteSpan, [4, 6]);
  assert.equal(r?.locationSpan, null);
  assert.equal(find('did a drift dive in Cozumel')?.location, 'Cozumel, Mexico');
  for (const t of ['Air, 15 litre tank', 'Current, strong', 'Turtle, two sharks',
    'my friend went diving at Salt Pier', 'we wish we were at Blue Corner',
    'last year we were at Blue Corner', 'saw sharks at the corner',
    'I went to a restaurant in Dahab']) assert.equal(find(t), null, t);
});

test('regional evidence, personal history and unrelated suggestions', () => {
  const local = createSiteMatcher([
    ["Steve's Bommie", 'Australia'], ['Half Moon Caye Wall', 'Belize'],
    ['Tatawa Besar', 'Indonesia', 'Komodo'], ['Elphinstone Reef', 'Egypt', 'Marsa Alam'],
    ['The Lagoon', 'France', 'Marseillan'], ['Siaes Corner', 'Palau'],
    ['Il-Hofra l-Blu', 'Croatia', 'Pula'],
  ].map(([name, country, area]) => ({
    name, country, area: area ?? null, id: name, places: [], aliases: [], latitude: null, longitude: null,
  })));
  const query = (text: string) => local.find(text.split(' '), empty);
  for (const text of ["Steve's body in Australia", 'Half Moon K-Wall in Belize', 'Tatai Bazaar and Komodo'])
    assert.ok(query(text)?.confident, text);
  assert.ok(local.find(["Steve's", 'body'], { past: [{ siteName: "Steve's Bommie" }] })?.confident);
  assert.equal(query("C's corner, pala")?.location, 'Palau');
  assert.equal(query('Elphin Stone Reef in Marza Allen')?.location, 'Marsa Alam, Egypt');
  assert.equal(query('Elphinstone Reef in pala')?.location, null);
  for (const name of ['Coral Bay', 'Twilight Zone']) {
    const r = query(name + ' in Croatia');
    assert.deepEqual(r?.candidates, []);
    assert.deepEqual(r?.siteSpan, [0, 2]);
    assert.equal(r?.location, 'Croatia');
  }
});

test('spoken introductions preserve the name and place indexes', () => {
  for (const opening of ['so yesterday', 'okay so today', 'on Monday', 'um', 'and then', 'last week', 'well right']) {
    for (const verb of ['we dove', 'I dived', 'we just dove', 'I went diving at']) {
      for (const [name, place, ending] of [
        ['Blue Corner', 'Palau', 'with Kenji.'], ['Salt Pier', 'Bonaire', 'again'], ['Hilma Hooker', 'Bonaire', 'yesterday'],
      ]) {
        const prefix = opening + ' ' + verb;
        const text = prefix + ' ' + name + ' in ' + place + ' ' + ending;
        const r = find(text);
        const start = prefix.split(' ').length;
        assert.ok(r?.confident, text);
        assert.equal(r.candidates[0].siteName, name);
        assert.deepEqual(r.siteSpan, [start, start + 2]);
        assert.deepEqual(r.locationSpan, [start + 3, start + 4]);
        assert.equal(r.location, place);
      }
    }
  }
});

test('labels, corrections, contrasts and short utterances', () => {
  for (const [text, name] of [
    ['So yesterday we dove Blue Corner in Palau with Kenji.', 'Blue Corner'],
    ['Yesterday we dove Blue Corner in Palau', 'Blue Corner'],
    ['So we dove blue corner in Palau', 'Blue Corner'],
    ['Okay so today we dove Salt Pier', 'Salt Pier'],
    ['On Monday I dived Hilma Hooker', 'Hilma Hooker'],
    ['We just dove Blue Corner in Palau with Kenji', 'Blue Corner'],
    ['um we dove blue corner', 'Blue Corner'],
    ['and then we dove Salt Pier', 'Salt Pier'],
    ['Dive site was Salt Pier', 'Salt Pier'],
    ['The site was Blue Corner in Palau', 'Blue Corner'],
    ['My first dive ever was at Blue Corner', 'Blue Corner'],
    ['Last week we dove Blue Corner in Palau', 'Blue Corner'],
    ['Last week we dove Blue Corner in Palau but today was Salt Pier', 'Salt Pier'],
    ['Actually it was Ulong Channel', 'Ulong Channel'],
    ['No, it was German Channel', 'German Channel'],
    ['We dove Salt Pier again', 'Salt Pier'],
    ['Site: Blue Corner', 'Blue Corner'],
  ]) {
    const r = find(text);
    assert.ok(r?.confident, text);
    assert.equal(r.candidates[0].siteName, name, text);
  }
  assert.deepEqual(find('we doveblue corner')?.siteSpan, [1, 3]);
});

test('other divers, non-events and observations', () => {
  for (const prefix of ['Kenji dived', 'Ben dove', 'yesterday Marco went diving at',
    'my buddy just dove', 'they dove', 'we wish we dove', 'we plan to dive',
    'did we dive', 'did we actually dive', 'what if we dove', 'I wonder if we dove',
    'we never dove', 'we saw a turtle at', 'I think we dove', 'we want to dive',
    'we might go diving at', 'she was at', 'the boat went to', 'he said we dove',
    'we were hoping to dive', 'we spotted rays at', 'we did not dive']) {
    for (const site of ['Blue Corner', 'Salt Pier', 'German Channel']) {
      const text = prefix + ' ' + site;
      assert.equal(find(text), null, text);
    }
  }
  for (const text of ['Marco said Blue Corner is great', 'Saw a turtle at Salt Pier',
    'the boat went to the dock', 'we dove the reef with Ben', 'Actually it was fantastic',
    'No it was an unknown wreck', 'Dropped in around 8:30, max depth 92 feet'])
    assert.equal(find(text), null, text);
});

const destinations = `Utila|Bunaken|Alor|Costa Brava|Providencia|Elba|Palau|Cozumel|Bonaire|Maldives|Philippines|Cayman Islands|Red Sea|Galapagos|Florida Keys|Cancun|Sharm El Sheikh|Dahab|Hurghada|Safaga|Marsa Alam|Egypt|Sudan|Jordan|Aqaba|Oman|Muscat|Fiji|Tonga|Samoa|Vanuatu|Guam|Yap|Chuuk|Kosrae|Pohnpei|Hawaii|Maui|Kona|Oahu|Kauai|Bali|Komodo|Lombok|Raja Ampat|Lembeh|Sulawesi|Java|Sumatra|Flores|Indonesia|Malaysia|Sipadan|Mabul|Tioman|Borneo|Thailand|Phuket|Koh Tao|Krabi|Vietnam|Nha Trang|Taiwan|Japan|Okinawa|Australia|Cairns|Sydney|Perth|Tasmania|New Zealand|Auckland|Mexico|La Paz|Tulum|Belize|Honduras|Roatan|Panama|Costa Rica|Colombia|Ecuador|Peru|Chile|Brazil|Argentina|Bahamas|Barbados|Aruba|Curacao|Jamaica|Cuba|Dominica|Grenada|Bermuda|Puerto Rico|Canada|Vancouver|California|Monterey|Catalina|Portugal|Madeira|Azores|Spain|Tenerife|Lanzarote|Ibiza|Mallorca|Menorca|France|Corsica|Sardinia|Sicily|Malta|Gozo|Cyprus|Greece|Crete|Rhodes|Turkey|Croatia|Norway|Iceland|Scotland|Ireland|Baltic Sea|North Sea|Caribbean Sea|Andaman Sea|Mediterranean Sea|Coral Sea|Black Sea|South Africa|Mozambique|Tanzania|Zanzibar|Kenya|Madagascar|Mauritius|Seychelles`.split('|');

const catalogue = createSiteMatcher(JSON.parse(readFileSync('src/sites/sites.json', 'utf8')));
const read = (text: string) => resolveSite(text.split(' '), empty, catalogue);

test('worldwide destinations retain their own name', () => {
  const normalize = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '');
  for (const name of destinations) {
    const result = read('We dove in ' + name.toLowerCase() + '.');
    assert.equal(normalize(result?.location?.split(',')[0] ?? ''), normalize(name), name);
    assert.equal(result?.siteName, undefined);
  }
  assert.equal(read('We dove in costa brava.')?.location, 'Costa Brava');
  assert.equal(read('We dove in Bonair.')?.location, 'Bonaire');
});

test('narration does not supply a site', () => {
  for (const opening of ['We dove', 'We dived', 'We went diving']) {
    for (const phrase of [
      'along the wall', 'off the boat', 'right off the beach', 'through a swim through',
      'into a cave', 'under the pier', 'over the sandy patch', 'past a big coral head',
      'back to the mooring', 'really deep today', 'straight down', 'out to sea',
      'very slowly', 'too far', 'quite shallow', 'just below the surface',
      'behind the guide', 'between two reefs', 'across the bay', 'beside the wreck',
      'against the current', 'toward shore', 'above the sand', 'below the boat',
      'a shallow reef', 'a steep slope', 'an easy drift', 'a short distance',
      'a little deeper', 'a few minutes', 'a rocky ledge', 'a sandy bottom patch',
      'in the morning', 'in the van', 'in the rain', 'in the current',
      'before lunch', 'after sunrise', 'twice today', 'with the group',
    ]) {
      const text = opening + ' ' + phrase + '.';
      assert.equal(read(text), undefined, text);
    }
  }
});

test('dive introductions preserve names and places', () => {
  for (const prefix of ['The', 'Our', 'My', "Today's"]) {
    for (const subject of ['dive site', 'site', 'dive', 'first dive', 'second dive', 'last dive']) {
      for (const cue of ['was', 'was at', 'today was']) {
        const text = [prefix, subject, cue, 'Blue Corner in Palau'].join(' ');
        const result = read(text);
        assert.equal(result?.siteName, 'Blue Corner', text);
        assert.equal(result?.location, 'Palau', text);
      }
    }
  }
  for (const place of ['Maldives', 'Philippines', 'Cayman Islands', 'Red Sea', 'Galapagos', 'Florida Keys']) {
    for (const cue of ['We dove', 'We dove a wreck', 'We dove Blue Corner']) {
      const text = cue + ' in the ' + place;
      assert.equal(read(text)?.location?.split(',')[0]?.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), place, text);
    }
  }
});

test('equivalent labels and evidence for nearby towns', () => {
  const local = createSiteMatcher(['Cancún', 'Cancun', 'Sharm El Sheikh', 'Sharm el-Sheikh'].map(name => ({
    id: name, name: 'Stone Arch', area: null, country: name.startsWith('C') ? 'Mexico' : 'Egypt',
    places: [name], aliases: [], latitude: null, longitude: null,
  })));
  for (const [name, label] of [['Cancun','Cancún, Mexico'], ['Sharm el Sheikh','Sharm El Sheikh, Egypt']]) {
    assert.equal(local.find(('we dove in ' + name).split(' '), empty)?.location, label);
  }
  const words = 'we dove in Kankun'.split(' ');
  assert.equal(local.find(words, empty)?.location, null);
  for (const context of [{ past: [], location: 'Cancun' }, { past: [{siteName:'Old Reef',location:'Cancun'}] }])
    assert.equal(local.find(words, context)?.location, 'Cancún, Mexico');
});
