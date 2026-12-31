import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiveDraft, FieldPatch } from '../contracts';
import { align } from './align.ts';
import { extractRules } from './rules.ts';
import { applyPatch, createExtractor, formatField } from './index.ts';

const today = '2026-12-30';
function phrase(text: string, id = 'p') {
  return {
    text,
    id,
    isFinal: true,
    words: text.split(' ').map((text, i) => ({ text, id: id + ':' + i })),
  };
}
const feet = (value: number) => ({ value, unit: 'feet' as const });
function read(text: string, draft: DiveDraft = {}) {
  const patches = extractRules(phrase(text), draft, today);
  for (const p of patches) {
    assert.ok(p.wordIds.length, p.field);
    draft = applyPatch(draft, p, new Set()).draft;
  }
  return draft;
}

test('prototype transcript', () => {
  assert.deepEqual(read('So yesterday we dove Blue Corner in Palau with Kenji.'), {
    date: '2026-12-29',
    siteName: 'Blue Corner',
    location: 'Palau',
    buddies: ['Kenji'],
  });
  const dive = read('Dropped in around 8:30, max depth 92 feet, 48 minutes.');
  assert.deepEqual(dive, { startTime: '08:30', maxDepth: feet(92), durationMinutes: 48 });
  assert.deepEqual(read('Water was 84, vis maybe 80 feet.'), {
    waterTemperature: { value: 84, unit: 'fahrenheit' },
    visibility: feet(80),
  });
  assert.deepEqual(read('Nitrox 32, started with 3000, came up with 700.'), {
    oxygenPercent: 32,
    startPressure: { value: 3000, unit: 'psi' },
    endPressure: { value: 700, unit: 'psi' },
  });
  assert.deepEqual(read('Saw reef sharks, a napoleon wrasse and a turtle.'), {
    marineLife: ['Reef sharks', 'Napoleon wrasse', 'Turtle'],
  });
  assert.deepEqual(read('Actually, max depth was 95.', dive), { ...dive, maxDepth: feet(95) });
});

test('metric, spoken numbers and abbreviations', () => {
  assert.deepEqual(
    read('Average depth twenty two metres, visibility 8m, water temperature 25 Celsius.'),
    {
      averageDepth: { value: 22, unit: 'meters' },
      visibility: { value: 8, unit: 'meters' },
      waterTemperature: { value: 25, unit: 'celsius' },
    },
  );
  assert.deepEqual(read('Started at 2:05 pm, start pressure 210 bar, ended with 50.'), {
    startTime: '14:05',
    startPressure: { value: 210, unit: 'bar' },
    endPressure: { value: 50, unit: 'bar' },
  });
  assert.deepEqual(read('5mm wetsuit, six kilograms, EAN32'), {
    exposureSuit: '5mm wetsuit',
    weight: { value: 6, unit: 'kilograms' },
    oxygenPercent: 32,
  });
  assert.deepEqual(read('On air, 8 lbs'), {
    oxygenPercent: 21,
    weight: { value: 8, unit: 'pounds' },
  });
});

test('skip ambiguous and negative mentions', () => {
  for (const text of [
    'Actually it was 95',
    'No air left',
    'Never saw sharks',
    'Safety stop 3 minutes',
    'Depth 95',
    'Started at 8:30',
  ]) {
    assert.deepEqual(read(text), text.startsWith('Started') ? { startTime: '08:30' } : {});
  }
});

test('minimal alignment', () => {
  const input = phrase('Yesterday, ninety two feet with Sam Smith.');
  assert.deepEqual(align(input, 'maxDepth', feet(92)), ['p:1', 'p:2', 'p:3']);
  assert.deepEqual(align(input, 'buddies', 'Sam Smith'), ['p:5', 'p:6']);
  assert.deepEqual(align(input, 'buddies', 'Sue'), []);
  assert.deepEqual(align(input, 'date', '2025-12-31', new Date(2026, 0, 1)), ['p:0']);
  assert.deepEqual(align(phrase('Nitrox 32'), 'oxygenPercent', 32), ['p:0', 'p:1']);
});

test('immutable merge and locks', () => {
  const draft = { buddies: ['Sam'], maxDepth: feet(92) };
  const base = { wordIds: [], phraseId: 'p' };
  const patch = { ...base, field: 'maxDepth', value: feet(95) } as const;
  assert.equal(applyPatch(draft, { ...patch, wordIds: [] }, new Set(['maxDepth'])).draft, draft);
  assert.equal(
    applyPatch(draft, { ...base, field: 'buddies', value: 'sam' }, new Set()).changed,
    false,
  );
  assert.deepEqual(
    applyPatch(draft, { ...base, field: 'buddies', value: 'Ben' }, new Set()).draft.buddies,
    ['Sam', 'Ben'],
  );
  assert.deepEqual(draft.buddies, ['Sam']);
  assert.equal(
    applyPatch(draft, { ...base, field: 'maxDepth', value: feet(92) }, new Set()).changed,
    false,
  );
});

test('display', () => {
  assert.equal(formatField('date', today), '30 Dec');
  assert.equal(formatField('maxDepth', feet(92)), '92 ft');
  assert.equal(formatField('oxygenPercent', 21), 'Air');
  assert.equal(formatField('oxygenPercent', 32), 'EAN32');
  assert.equal(formatField('durationMinutes', 48), '48 min');
  assert.equal(formatField('waterTemperature', { value: 84, unit: 'fahrenheit' }), '84 °F');
});

function setup() {
  const patches: FieldPatch[] = [];
  const errors: Error[] = [];
  const timings: number[] = [];
  return {
    patches,
    errors,
    timings,
    today,
    getDraft: () => ({}),
    onPatches: (p: FieldPatch[]) => patches.push(...p),
    onError: (e: Error) => errors.push(e),
    onTiming: (n: number) => timings.push(n),
  };
}
test('immediate fills, ordered context, stale and duplicate suppression', async () => {
  const opts = setup();
  const calls: string[] = [];
  const queue = createExtractor({
    ...opts,
    model: async (text, date, prior, draft) => {
      calls.push(prior);
      await Promise.resolve();
      if (!prior) return { maxDepth: feet(80), buddies: ['sam'], notes: 'Calm' };
      assert.equal(draft.notes, 'Calm');
      return { maxDepth: feet(95) };
    },
  });
  queue.push({ ...phrase('Air'), isFinal: false });
  queue.push(phrase('Calm with Sam.'));
  queue.push(phrase('Max depth 95 feet', 'q'));
  assert.deepEqual(
    opts.patches.map((p) => p.field),
    ['buddies', 'maxDepth'],
  );
  await queue.idle();
  assert.deepEqual(calls, ['', 'Calm with Sam.']);
  assert.deepEqual(opts.errors, []);
  assert.deepEqual(
    opts.patches.map((p) => p.field),
    ['buddies', 'maxDepth', 'notes'],
  );
  assert.equal(opts.timings.length, 2);
});
test('failure preserves rules and allows next model result', async () => {
  const opts = setup();
  const queue = createExtractor({
    ...opts,
    model: async (text) => {
      if (text === 'Air') throw new Error('guardrail');
      return { notes: text };
    },
  });
  queue.push(phrase('Air'));
  queue.push(phrase('Quiet', 'q'));
  await queue.idle();
  assert.equal(opts.errors.length, 1);
  assert.deepEqual(
    opts.patches.map((p) => p.value),
    [21, 'Quiet'],
  );
});
test('cancel silences pending and future work', async () => {
  const opts = setup();
  let calls = 0;
  const queue = createExtractor({
    ...opts,
    model: async () => {
      calls++;
      return { notes: 'Late' };
    },
  });
  queue.push(phrase('Late'));
  queue.push(phrase('Later', 'q'));
  await Promise.resolve();
  queue.cancel();
  queue.push(phrase('Air', 'r'));
  await queue.idle();
  assert.equal(calls, 1);
  assert.deepEqual(opts.patches, []);
});

test('ambiguous units and plans remain blank', () => {
  for (const text of [
    'Not 45 minutes',
    'Water was 20 feet',
    'Air temperature 84 Fahrenheit',
    'Planned 40 minutes',
    'Average 50',
    'Started at 8',
  ]) {
    const draft: DiveDraft = { maxDepth: feet(70), startPressure: { unit: 'bar', value: 200 } };
    assert.deepEqual(read(text, draft), draft);
  }
});

test('model-only correction receives prior depth and local date', async () => {
  const opts = setup();
  const queue = createExtractor({
    ...opts,
    today: new Date(2026, 0, 1, 0, 1),
    model: async (text, date, previous, context) => {
      assert.equal(date, '2026-01-01');
      if (!previous) return {};
      assert.deepEqual(context.maxDepth, feet(92));
      return { maxDepth: feet(95) };
    },
  });
  queue.push(phrase('Max depth 92 feet'));
  queue.push(phrase('Actually it was 95', 'c'));
  await queue.idle();
  assert.deepEqual(opts.errors, []);
  assert.deepEqual(opts.patches[1], {
    field: 'maxDepth',
    value: feet(95),
    phraseId: 'c',
    wordIds: ['c:3'],
  });
});

test('exclude unrelated, negated and hypothetical clauses', () => {
  for (const text of [
    'It took 20 minutes to get to the site.',
    "Next time I'll go with Sarah.",
    'Safety stop at 5 meters for 3 minutes',
    "We didn't see any turtles",
    'My last dive was 30 meters',
    'Surface interval was 60 minutes',
    'The boat ride took forty minutes',
    'We drove for 25 minutes from the marina',
    'We waited on the surface for eight minutes',
    'Spent 4 minutes at the deco stop',
    'My buddy went to 38 meters',
    'Sarah saw a turtle',
    'On our previous dive we saw reef sharks',
    'I wish we saw dolphins',
    'We hoped to dive with Maya',
    'If we dove with Alex we could stay 50 minutes',
    'I would use a 7 mm wetsuit',
    'They started with 210 bar',
    'On my last dive, we saw sharks',
    'They started with 210 bar and ended with 70 bar',
    'Strong current on the hook.',
  ])
    assert.deepEqual(read(text), {}, text);
});

test('retain actual dive facts across changes of subject', () => {
  assert.deepEqual(read('Kenji hit 40 meters but I stayed at 28'), {});
  assert.deepEqual(read('Got down to thirty two meters'), {
    maxDepth: { value: 32, unit: 'meters' },
  });
  assert.deepEqual(read('my buddy went to 40 meters but I got down to ninety two feet'), {
    maxDepth: feet(92),
  });
  assert.deepEqual(read('We saw dolphins but no sharks'), { marineLife: ['Dolphins'] });
  assert.deepEqual(read('We never saw sharks but we saw a turtle'), { marineLife: ['Turtle'] });
  assert.deepEqual(read('Dive time 47 minutes, safety stop 3 minutes'), { durationMinutes: 47 });
  assert.deepEqual(read('We dove with Maya next time I will go with Sarah'), { buddies: ['Maya'] });
  assert.deepEqual(
    read('max depth ninety two feet vis was fifteen meters started with 210 bar ended with 55 bar'),
    {
      maxDepth: feet(92),
      visibility: { value: 15, unit: 'meters' },
      startPressure: { value: 210, unit: 'bar' },
      endPressure: { value: 55, unit: 'bar' },
    },
  );
  assert.deepEqual(read('We were underwater for an hour and five minutes'), {
    durationMinutes: 65,
  });
  assert.deepEqual(read('Gas was EANx 32'), { oxygenPercent: 32 });
  assert.deepEqual(read('Oxygen was thirty two percent'), { oxygenPercent: 32 });
});

test('suit thickness preserves spoken evidence', () => {
  const text = 'Dove with a 5 mil wetsuit and 12 pounds.';
  assert.deepEqual(read(text), {
    exposureSuit: '5 mm wetsuit',
    weight: { value: 12, unit: 'pounds' },
  });
  assert.deepEqual(
    extractRules(phrase(text), {}, today).find((p) => p.field === 'exposureSuit')?.wordIds,
    ['p:3', 'p:4', 'p:5'],
  );
  for (const [source, exposureSuit] of [
    ['five mil wetsuit', '5 mm wetsuit'],
    ['5 mm wetsuit', '5 mm wetsuit'],
    ['3/2 wetsuit', '3/2 mm wetsuit'],
    ['three millimeters shorty', '3 mm shorty'],
    ['one millimeter wetsuit', '1 mm wetsuit'],
    ['drysuit', 'drysuit'],
    ['rash guard', 'rash guard'],
  ])
    assert.deepEqual(read('I wore a ' + source), { exposureSuit });
});

const meters = (value: number) => ({ value, unit: 'meters' as const });

test('keep independent facts and carry local units', () => {
  const cases: [string, DiveDraft][] = [
    ['Dove Blue Corner in Palau with my buddy Kenji.', { siteName:'Blue Corner', location:'Palau', buddies:['Kenji'] }],
    ['Max depth 92 feet, 48 minutes, nice slow ascent.', {maxDepth:feet(92), durationMinutes:48}],
    ['No current, max depth 30 meters.', {maxDepth:meters(30)}],
    ['Max depth 30 meters with no current', {maxDepth:meters(30)}],
    ['The drive over was 45 minutes and the dive was 52 minutes.', {durationMinutes:52}],
    ['third dive with Priya and Ben', {buddies:['Priya','Ben']}],
    ['Average depth was fourteen meters, max was twenty six.', {averageDepth:meters(14),maxDepth:meters(26)}],
    ['I had 200 bar at the start and finished with 50.', {startPressure:{value:200,unit:'bar'},endPressure:{value:50,unit:'bar'}}],
    ['Vis was awful, maybe 3 meters.', {visibility:meters(3)}],
    ['Wore a 7 mil and 8 kilos.', {exposureSuit:'7 mm wetsuit',weight:{value:8,unit:'kilograms'}}],
    ['in the water by 7:45', {startTime:'07:45'}],
    ['We dove Salt Pier last Tuesday.', {siteName:'Salt Pier',date:'2026-12-29'}],
    ['The wreck sits at 40 meters but we only went to 32.', {maxDepth:meters(32)}],
    ['Descent took 4 minutes, dive time 46 minutes.', {durationMinutes:46}],
  ];
  for (const [text, expected] of cases) assert.deepEqual(read(text), expected, text);
});

test('exclude other divers, unrelated values and non-events', () => {
  for (const text of [
    'Our guide went to 35 meters.',
    'The instructor saw a turtle.',
    'My buddy had 200 bar at the start.',
    "The divemaster’s average depth was 18 meters.",
    'My guide wore a 7 mil and 8 kilos.',
    'The instructor started with 210 bar.',
    'My buddy Ben went to 40 meters.',
    'The ascent took 5 minutes.',
    'A 6 minute descent.',
    'Descent time was 8 minutes.',
    'We stopped for 3 minutes.',
    'Safety stop at 6 meters for 5 minutes.',
    'Deco stop lasted 10 minutes.',
    'We spent 7 minutes on the ascent.',
    'The drive over was 45 minutes.',
    'The wreck sits at 40 meters.',
    'We never dove Salt Pier last Tuesday.',
    'We plan to dive with Priya and Ben.',
    'No visibility at 5 meters.',
    'I wore a 7 mil hood.',
    'I wish I wore a 7 mil.',
    'Tomorrow we will be in the water by 7:45.',
    'No sharks or turtles were spotted.',
    'We could have finished with 50 bar.',
  ]) assert.deepEqual(read(text), {}, text);
});

test('ordered model context is independent of live rules and stale results', async () => {
  for (const third of ['Sorry, make that 30.', 'Max depth was 30.']) {
    for (const later of [false, true]) {
      const opts = setup();
      let live: DiveDraft = {location:'Palau'};
      const contexts: DiveDraft[] = [];
      let release!: (draft: DiveDraft) => void;
      const delayed = new Promise<DiveDraft>(resolve => { release = resolve; });
      const queue = createExtractor({
        ...opts,
        getDraft: () => live,
        onPatches: patches => {
          opts.onPatches(patches);
          for (const patch of patches) live = applyPatch(live, patch, new Set()).draft;
        },
        model: async (_, __, ___, context) => {
          contexts.push(context);
          if (contexts.length === 2) return delayed;
          if (contexts.length === 3) return {maxDepth:meters(30)};
          return {};
        },
      });
      queue.push(phrase('Max depth 80 feet.'));
      await queue.idle();
      queue.push(phrase('Wait, actually 28 meters.', 'b'));
      await Promise.resolve();
      queue.push(phrase(third,'c'));
      if (later) queue.push(phrase('Max depth 99 feet, 45 minutes.', 'd'));
      release({maxDepth:meters(28)});
      await queue.idle();
      assert.deepEqual(opts.errors, []);
      assert.deepEqual(contexts[2], {location:'Palau',maxDepth:meters(28)});
      if (later) assert.deepEqual(contexts[3], {location:'Palau',maxDepth:meters(30)});
      assert.deepEqual(live.maxDepth, later ? feet(99) : meters(30));
      if (later) assert.equal(opts.patches.at(-1)?.phraseId,'d');
    }
  }
});

test('require evidence for dive measurements and direct sightings', () => {
  for (const text of [
    'The briefing took 15 minutes.',
    'My computer said 5 minutes of no deco left at 28 meters.',
    'We saw a shark documentary last night.',
    '45 minutes.',
    'Lunch, 20 minutes.',
    'Max depth 20 meters, briefing 15 minutes.',
    'We saw a shark tooth.',
    'Saw a shark cage.',
    'Saw a turtle shirt.',
    'We spotted a dolphin poster.',
    'Saw a shark sign.',
    'We saw a photo of a turtle.',
    'We saw dolphins from the boat.',
    'We saw sharks at the aquarium.',
    'From shore we saw dolphins.',
    'From the boat, we saw dolphins.',
    'My luggage weight was 15 kg.',
    'The bag weighed 6 kilos.',
    'I packed 8 pounds of snacks.',
    'Road visibility was 30 meters.',
    'Airport visibility 500 feet.',
    'Room temperature was 75 Fahrenheit.',
    'Drinking water was 80 Fahrenheit.',
    'The compressor started on 210 bar.',
    'Started with 700 dollars.',
    'The pool was 20 feet deep.',
    'The anchor went down to 15 meters.',
    'The line went to 20 meters.',
    'The presentation lasted an hour.',
  ]) {
    assert.deepEqual(read(text), text.startsWith('Max depth') ? {maxDepth:meters(20)} : {}, text);
  }
});

test('spoken decimal, paired pressures and supported dive cues', () => {
  const cases: [string, DiveDraft][] = [
    ['Max depth twenty four point five meters', {maxDepth:meters(24.5)}],
    ['Started on 210 bar, ended on 60.', {startPressure:{value:210,unit:'bar'},endPressure:{value:60,unit:'bar'}}],
    ['18 meters, 55 minutes', {durationMinutes:55}],
    ['Max depth 92 feet, 48 minutes', {maxDepth:feet(92),durationMinutes:48}],
    ['45 minutes, max depth 20 meters', {durationMinutes:45,maxDepth:meters(20)}],
    ['Bottom time was 31 minutes', {durationMinutes:31}],
    ['The dive lasted an hour', {durationMinutes:60}],
    ['We dove for forty minutes', {durationMinutes:40}],
    ['We dived for 42 minutes', {durationMinutes:42}],
    ['We stayed down for 33 minutes', {durationMinutes:33}],
    ['We were under for 29 minutes', {durationMinutes:29}],
    ['Total time 50 minutes', {durationMinutes:50}],
    ['Run time 51 minutes', {durationMinutes:51}],
    ['I spotted a green turtle', {marineLife:['Green turtle']}],
    ['Weights 4 kg', {weight:{value:4,unit:'kilograms'}}],
    ['Visibility was 12 metres', {visibility:meters(12)}],
    ['Water temp 23 C', {waterTemperature:{value:23,unit:'celsius'}}],
  ];
  for (const [text, expected] of cases) assert.deepEqual(read(text), expected, text);
});

test('spoken summaries, equipment and observations', () => {
  const kg = (value: number) => ({ value, unit: 'kilograms' });
  assert.deepEqual(read('48 minutes total.'), { durationMinutes: 48 });
  assert.deepEqual(read('we were down for 50 minutes'), { durationMinutes: 50 });
  const summary = 'Max depth 30, bottom time 40.';
  assert.deepEqual(read(summary), { durationMinutes: 40 });
  assert.deepEqual(read(summary, { visibility: meters(8) }), { visibility: meters(8), durationMinutes: 40 });
  assert.deepEqual(read(summary, { maxDepth: feet(20) }), { maxDepth: feet(30), durationMinutes: 40 });
  assert.deepEqual(read('Used 4 kilos and a 3 mil shorty.'), {
    weight: kg(4), exposureSuit: '3 mm shorty',
  });
  assert.deepEqual(read('Weights 4 kilos. Sorry, 5 kilos.'), { weight: kg(5) });
  assert.deepEqual(read('Max 18 meters, 55 minutes, 5 kilos.'), {
    maxDepth: meters(18), durationMinutes: 55, weight: kg(5),
  });
  assert.deepEqual(read('loads of barracuda'), { marineLife: ['Barracuda'] });
  assert.deepEqual(read('a nurse shark'), { marineLife: ['Nurse shark'] });
  assert.deepEqual(read('Saw loads of barracuda and a nurse shark.'), {
    marineLife: ['Barracuda', 'Nurse shark'],
  });
  assert.deepEqual(read('with my instructor Marco at Shark Point in Phuket this morning'), {
    buddies: ['Marco'], siteName: 'Shark Point', location: 'Phuket', date: today,
  });
});

test('unrelated measurements, equipment and animal mentions', () => {
  for (const text of [
    'Lunch was 45 minutes.',
    'The tank weighs 15 kilos.',
    'Kenji lost his 6 kilo belt.',
    'We waited for 10 minutes at the mooring line.',
    'The briefing took 15 minutes.',
    'It was 32 degrees on the boat.',
    'We saw a shark documentary last night.',
    'The pool is 5 meters deep.',
    'Lunch lasted 48 minutes total.',
    'The briefing was 48 minutes total.',
    'We were down for 50 minutes on the boat.',
    'They were down for 50 minutes.',
    'Bottom time 40 seconds.',
    'Bottom time 40 dollars.',
    'Used 4 kilos of ice.',
    'Sorry, 5 kilos.',
    'The camera weighs 5 kilos.',
    'A nurse shark poster.',
    'Loads of barracuda photos.',
    'We saw a nurse shark documentary.',
    'A tiger shark tooth.',
    'We saw a seahorse on TV.',
    'We wanted to see loads of barracuda.',
  ]) assert.deepEqual(read(text), {}, text);
});

test('weight corrections require recent context across phrases', async () => {
  const opts = setup();
  const queue = createExtractor({ ...opts, model: async () => ({}) });
  queue.push(phrase('Used 4 kilos and a 3 mil shorty.', 'a'));
  queue.push(phrase('Sorry, 5 kilos.', 'b'));
  queue.push(phrase('Lunch was great.', 'c'));
  queue.push(phrase('Sorry, 6 kilos.', 'd'));
  await queue.idle();
  assert.deepEqual(opts.patches.filter(p => p.field === 'weight').map(p => p.value.value), [4, 5]);
});

test('only the final explicit scalar reaches any live draft', async () => {
  for (const result of [{}, {maxDepth:meters(25)}, {maxDepth:meters(33)}]) {
    const opts = setup();
    let live: DiveDraft = {};
    const drafts: DiveDraft[] = [];
    const queue = createExtractor({
      ...opts, model: async () => result, getDraft: () => live,
      onPatches: patches => {
        for (const patch of patches) {
          live = applyPatch(live, patch, new Set()).draft;
          drafts.push(live);
        }
      },
    });
    const input = phrase('Max depth 20 meters. Actually max depth 25 meters.');
    assert.deepEqual(read(input.text), {maxDepth:meters(25)});
    queue.push(input);
    assert.deepEqual(live, {maxDepth:meters(25)});
    await queue.idle();
    assert.deepEqual(opts.errors, []);
    assert.deepEqual(drafts, [{maxDepth:meters(25)}]);
  }
});

test('reject descriptions, calendar names, other divers and unused gear', () => {
  for (const text of [
    'We dove early in the morning.', 'We dove deep in the afternoon.',
    'We dove solo in Cozumel.', 'I dove at night in Bali.',
    'We dove twice in Bonaire.', 'We dove for an hour in Mexico.',
    'My buddy has a 5mm wetsuit.', 'My buddy wears a 7mm wetsuit.',
    'My instructor uses a drysuit.', 'I forgot my 5mm wetsuit.',
    'I left my hood and 5mm wetsuit at home.', 'My buddy has 200 bar',
    'My guide carries 6 kilos', 'We dove Blue Corner in December.',
    'I dove Coral Bay in the morning.', 'I dove Blue Corner in Monday.',
    'We dove Friday in Bali.', 'We dove Night in Palau.',
    'We dove coral reef in Bali.', 'I dove Shark Point in bali.',
    'We dove Blue Corner in January.', 'I bought a drysuit.',
    'I borrowed my old wetsuit.', 'I packed a shorty.', 'Maya rented a wetsuit.',
    'My friend breathes Nitrox 32.', 'My instructor reports max depth 28 meters.',
    'Our guide recorded bottom time 44 minutes.', 'My partner started at 9:45.',
    'My buddy Ben used Nitrox 36.', 'Our divemaster reports start pressure 210 bar.',
    'I ordered Nitrox 32.', 'My buddy Ben, weights 6 kilos.',
  ]) assert.deepEqual(read(text), {}, text);
});

test('proper names, direct gear cues and sightings', () => {
  for (const siteName of ['Bay of Pigs', '1000 Steps', 'Um El Faroud', 'The Cathedral',
    'Reef of the Kings', 'Île de Ré', 'Salt Pier', 'Blue Hole']) {
    assert.deepEqual(read('We dove ' + siteName + ' in Puerto Rico.'), {siteName, location:'Puerto Rico'});
  }
  assert.deepEqual(read('I spotted a nurse shark under a ledge.'), {marineLife:['Nurse shark']});
  assert.deepEqual(read('I dove in a drysuit.'), {exposureSuit:'drysuit'});
  assert.deepEqual(read('We were wearing a shorty.'), {exposureSuit:'shorty'});
  assert.deepEqual(read('I used Nitrox 36.'), {oxygenPercent:36});
  assert.deepEqual(read('My buddy wears a wetsuit but I wore a drysuit.'), {exposureSuit:'drysuit'});
  assert.deepEqual(read('I dove on air.'), {oxygenPercent:21});
  assert.deepEqual(read('I wore my 5mm wetsuit.'), {exposureSuit:'5mm wetsuit'});
});

test('same-phrase model names replace rule guesses while preserving prior buddies and locks', async () => {
  const opts = setup();
  let live: DiveDraft = {buddies:['Joe']};
  const queue = createExtractor({
    ...opts, getDraft: () => live,
    onPatches: patches => {
      for (const patch of patches) live = applyPatch(live, patch, new Set(['location'])).draft;
    },
    model: async () => ({siteName:'Blue Cove', location:'Mexico', buddies:['Samantha','Ana'], exposureSuit:'shorty'}),
  });
  queue.push(phrase('We dove Blue Corner in Palau with Sam. I wore a wetsuit.'));
  assert.deepEqual(live.buddies, ['Joe','Sam']);
  await queue.idle();
  assert.deepEqual(opts.errors, []);
  assert.deepEqual(live, {siteName:'Blue Cove', buddies:['Joe','Samantha','Ana'], exposureSuit:'shorty'});
});

test('explicit units hold while inferred units and names can change', async () => {
  const opts = setup();
  let live: DiveDraft = {maxDepth:feet(80)};
  const queue = createExtractor({
    ...opts, getDraft: () => live,
    onPatches: patches => {
      for (const patch of patches) live = applyPatch(live, patch, new Set()).draft;
    },
    model: async () => ({
      maxDepth:meters(25), startPressure:{value:3000,unit:'psi'},
      location:'Cozumel', durationMinutes:30, oxygenPercent:36,
    }),
  });
  queue.push(phrase('Max depth 25. Started with 200 bar. We dove Salt Pier in Bonaire. Bottom time 40 minutes. Nitrox 32.'));
  assert.deepEqual(live.maxDepth, feet(25));
  await queue.idle();
  assert.deepEqual(opts.errors, []);
  assert.deepEqual(live, {
    maxDepth:meters(25), startPressure:{value:200,unit:'bar'}, siteName:'Salt Pier',
    location:'Cozumel', durationMinutes:40, oxygenPercent:32,
  });
});

test('later live names survive a delayed model response', async () => {
  const opts = setup();
  const queue = createExtractor({
    ...opts,
    model: async (_, __, prior) => prior ? {} : {siteName:'Old Reef', location:'Fiji', exposureSuit:'shorty'},
  });
  queue.push(phrase('We dove Coral Bay in Bali. I wore a wetsuit.'));
  queue.push(phrase('We dove Salt Pier in Bonaire. I wore a drysuit.', 'q'));
  await queue.idle();
  assert.deepEqual(opts.errors, []);
  assert.deepEqual(opts.patches.map(p => p.value), ['Coral Bay','Bali','wetsuit','Salt Pier','Bonaire','drysuit']);
});

test('adjacent corrections use the original field and the corrected evidence', () => {
  const bar = (value: number) => ({ value, unit: 'bar' });
  for (const [input, expected] of [
    ['Max depth 20 meters. Actually it was 25 meters.', {maxDepth: meters(25)}],
    ['Max depth 20 meters, no, 25 meters.', {maxDepth: meters(25)}],
    ['Started with 200 bar, no wait, 210 bar.', {startPressure: bar(210)}],
    ['Dive time 40 minutes, actually 45.', {durationMinutes:45}],
    ['Wore a 3mm wetsuit. Actually wore a 5mm wetsuit.', {exposureSuit:'5mm wetsuit'}],
    ['Max depth 20 meters, no current, 25 meters visibility', {maxDepth:meters(20), visibility:meters(25)}],
    ['Started with 200 bar, no, we ended with 50 bar', {startPressure:bar(200), endPressure:bar(50)}],
    ['Actually, 48 minutes total', {durationMinutes:48}],
    ['max depth twenty metres sorry twenty five', {maxDepth:meters(25)}],
    ['average depth 10 m i mean thirty feet', {averageDepth:feet(30)}],
    ['visibility 8 meters make that ten', {visibility:meters(10)}],
    ['ended with 40 bar correction fifty bar', {endPressure:bar(50)}],
    ['started with 190 bar rather 3000 psi', {startPressure:{value:3000,unit:'psi'}}],
    ['bottom time thirty minutes scratch that forty two minutes', {durationMinutes:42}],
    ['max depth 21m actually 22m sorry 23m', {maxDepth:meters(23)}],
    ['water temperature 21 celsius actually 72 fahrenheit', {waterTemperature:{value:72,unit:'fahrenheit'}}],
    ['weights 6 kilos no 5', {weight:{value:5,unit:'kilograms'}}],
    ['nitrox 32 sorry 36', {oxygenPercent:36}],
    ['i wore a five millimeter wetsuit', {exposureSuit:'5 mm wetsuit'}],
    ['we were on nitrox thirty two', {oxygenPercent:32}],
    ['my drysuit', {exposureSuit:'drysuit'}],
    ['a 3mm wetsuit', {exposureSuit:'3mm wetsuit'}],
    ['we used ean36', {oxygenPercent:36}],
    ['dive time 30 minutes actually one hour', {durationMinutes:60}],
  ] as const) assert.deepEqual(read(input), expected, input);
});

test('reject incidental equipment and unrelated corrections', () => {
  for (const input of [
    'My 5mm wetsuit is broken.', 'My drysuit is at the shop.',
    'A 7mm wetsuit was hanging on the rack.', 'Two people had a 5mm wetsuit.',
    'Two people were on nitrox 32.', 'My nitrox 32 tank was empty.',
    'We dove with Monday.', 'no problems, 45 minutes',
    'We dove with February.', 'Also with Saturday.', 'We dove with May.',
    'three divers used nitrox thirty two', 'five people had a drysuit',
    'my wetsuit needs repairs', 'a drysuit costs 500 dollars',
    'nitrox 32 was unavailable', 'nitrox thirty six tank leaked',
    'my shorty has a hole', 'one passenger packed a wetsuit',
    'a rash guard was missing', 'my five mil wetsuit tore',
    'two divers were wearing shorties', 'my nitrox 32 ran out',
  ]) assert.deepEqual(read(input), {}, input);
  for (const tail of ['actually 50 bar', 'sorry 5 kilos', 'no problems, 45 minutes', 'rather 25 meters away'])
    assert.deepEqual(read('max depth 20 meters, ' + tail), {maxDepth:meters(20)});
});

test('only unresolved corrections release explicit measurements to the model', async () => {
  for (const [tail, depth] of [['actually maybe twenty five',25], ['sorry 24 meters',24]] as const) {
    const opts = setup();
    const queue = createExtractor({...opts, model:async () => ({maxDepth:meters(25)})});
    queue.push(phrase('max depth 20 meters ' + tail));
    await queue.idle();
    assert.deepEqual(opts.patches.at(-1)?.value, meters(depth));
  }
});

test('buddy revisions respect later mentions and distinguish absence from empty', async () => {
  for (const [second, firstResult, expected] of [
    ['Maya', {buddies:['Koji']}, ['Koji','Maya']],
    ['Kenji', {buddies:['Koji']}, ['Koji','Kenji']],
    ['Maya', {buddies:['Maya','Koji']}, ['Maya','Koji']],
    ['Maya', {buddies:[]}, ['Maya']],
    ['Maya', {}, ['Kenji','Maya']],
  ] as [string,DiveDraft,string[]][]) {
    let live: DiveDraft = {};
    let replay: DiveDraft = {};
    const queue = createExtractor({...setup(), getDraft:() => live,
      onPatches: patches => {
        for (const patch of patches) live = applyPatch(live, patch, new Set()).draft;
      },
      model: async (text, date, prior, context) => {
        if (!prior) return firstResult;
        replay = context;
        return text.startsWith('Also') ? {buddies:[second]} : {};
      },
    });
    queue.push(phrase('We dove with Kenji.', 'a'));
    queue.push(phrase('Also with ' + second + '.', 'b'));
    queue.push(phrase('Done.', 'c'));
    await queue.idle();
    assert.deepEqual(live.buddies, expected);
    assert.deepEqual(replay, live);
  }
});

test('a later duplicate takes its earlier corrected position', async () => {
  let live: DiveDraft = {};
  const queue = createExtractor({
    ...setup(), getDraft: () => live,
    onPatches: patches => {
      for (const patch of patches) live = applyPatch(live, patch, new Set()).draft;
    },
    model: async (_, __, prior) => prior ? {} : { buddies: ['Koji'] },
  });
  queue.push(phrase('We dove with Kenji.', 'a'));
  queue.push(phrase('Also with Maya and Koji.', 'b'));
  await queue.idle();
  assert.deepEqual(live.buddies, ['Koji', 'Maya']);
});
