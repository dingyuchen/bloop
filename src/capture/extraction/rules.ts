import { quantities } from './quantities.ts';
import type { DiveDraft, FieldId, FieldPatch, TranscriptPhrase } from '../contracts';
import { applyPatch } from './draft.ts';
import { company } from '../../sites/company.ts';
import { align, localDate, normalizeWords, units } from './align.ts';

export const correctionCue = /^(?:actually|no(?: wait| actually)?|sorry|i mean|make that|correction|rather|scratch that)\b(?! (?:current|surge|waves|problems|issues)\b)/;
const families = {
  meters: 'length', feet: 'length', bar: 'pressure', psi: 'pressure',
  kilograms: 'mass', pounds: 'mass', celsius: 'temperature', fahrenheit: 'temperature',
};

export function correctedValue(previous: FieldPatch, clause: TranscriptPhrase): FieldPatch | undefined {
  const body = normalizeWords(clause.text).replace(correctionCue, '').trim()
    .replace(/^(?:it was|that was|it is|make that) /, '');
  if (previous.field === 'buddies' && /^(?:sorry|actually|i mean|correction)\b/i.test(clause.text)) {
    const name = clause.words.at(-1)!;
    const value = name.text.replace(/[.!?,]+$/, '');
    if (/^[A-Z][a-z]+$/.test(value) && body === value.toLowerCase() && !/^(air|nitrox|water|visibility|reef|sharks|turtles)$/.test(body))
      return { ...previous, value, wordIds: [name.id] };
  }
  const match = body.match(/^(\d+(?:\.\d+)?) ?([a-z°% ]*)$/);
  if (!match) return;
  const value = Number(match[1]);
  const suffix = match[2];
  const evidence = { wordIds: align(clause, previous.field, body) };
  if (typeof previous.value === 'object') {
    const old = previous.value.unit;
    if (previous.field === 'waterTemperature' && /^degrees?$/.test(suffix) && value <= 105)
      return { ...previous, ...evidence, value: { value, unit: value > 40 ? 'fahrenheit' : previous.value.unit } };
    const unit = suffix ? (Object.keys(units) as (keyof typeof units)[])
      .find(key => new RegExp('^(?:' + units[key] + ')$').test(suffix)) : old;
    if (unit && families[unit] === families[old])
      return { ...previous, ...evidence, value: { value, unit } } as FieldPatch;
  }
  if (previous.field === 'durationMinutes' && value > 0 && /^(?:min(?:ute)?s?|hours?)?$/.test(suffix))
    return { ...previous, ...evidence, value: suffix.startsWith('hour') ? value * 60 : value };
  if (previous.field === 'oxygenPercent' && value >= 21 && value <= 100 && /^(?:percent|%)?$/.test(suffix))
    return { ...previous, ...evidence, value };
}

export function extractRules(
  phrase: TranscriptPhrase,
  draft: DiveDraft,
  today: Date | string,
  afterWeight = !!draft.weight, summary = false,
): FieldPatch[] {
  if (!phrase.isFinal) return [];
  const patches: FieldPatch[] = [];
  const unlocked = new Set<FieldId>();
  // Keep lists and compound numbers together. Split at changes of speaker
  // or topic even when the recogniser omitted sentence punctuation.
  let start = 0;
  let referenceUnit: 'meters' | 'feet' | undefined;
  const words = phrase.words;
  for (let i = 1; i <= words.length; i++) {
    const tail = words
      .slice(i, i + 3)
      .map((w) => w.text)
      .join(' ');
    const prev = words[i - 1].text;
    const cueAhead = !/^no deco/i.test(tail) && correctionCue.test(normalizeWords(tail)) &&
      !(/^no,?$/i.test(prev) && /^actually\b/i.test(tail));
    if (
      !cueAhead && i < words.length &&
      !/[.!?;]$/.test(prev) &&
      !/^(?:but|so we|so i|however|whereas|this dive|this time|no(?! deco)|without|next time|next dive|tomorrow)\b/i.test(tail) &&
      !(
        !(/(?:minutes?|mins?|hours?),$/i.test(prev) && /^(?:max|average|depth|vis|visibility)\b/i.test(tail)) &&
        (/^(?:and|while|then|so),?$/i.test(prev) || /,$/.test(prev)) &&
        /^(?:i|we|my|he|she|they|no|not|never|didn|saw|started|came up|hit|went (?:to|down)|stayed|dropped|reached|surfaced|got (?:to|down)|water|vis|visibility|dive time|bottom time|max|average|the dive was|safety|surface|the boat|it took|[a-z]+ (?:hit|went|saw|dove|reached))\b/i.test(
          tail,
        )
      )
    )
      continue;
    const span = words.slice(start, i);
    const text = span.map((w) => w.text).join(' ');
    // A comma or conjunction can continue a plan or someone else's account.
    if (
      i < words.length &&
      !/[.!?;]$/.test(prev) &&
      !/^(?:but|so we|so i|however|whereas|this dive|this time|the dive was)\b/i.test(tail) &&
      !/^no(?: wait)?$/i.test(normalizeWords(text)) && excluded(normalizeWords(text).replace(/^no actually /, 'actually '))
    ) continue;
    const priorId = words[start - 1]?.id;
    start = i;
    // A reference depth can supply a unit, never the diver's depth.
    const implied = /^but (?:we|I) (?:only )?went to/i.test(text)
      ? referenceUnit
      : /^max(?:imum)? was /i.test(text) && patches.some(p => p.field === 'averageDepth')
        ? draft.averageDepth?.unit
        : undefined;
    const reference = normalizeWords(text).match(/\b(?:wreck|reef|bottom) (?:sits|lies|is|was) at \d+(?:\.\d+)? (meters?|metres?|feet|ft)$/);
    referenceUnit = reference ? (reference[1].startsWith('m') ? 'meters' : 'feet') : undefined;
    const clause = { ...phrase, words: span, text };
    const cue = correctionCue.test(normalizeWords(text));
    const previous = cue && patches.findLast(p => p.wordIds.at(-1) === priorId);
    const corrected = previous && correctedValue(previous, clause);
    if (corrected && corrected.field === 'buddies' && previous) patches.splice(patches.indexOf(previous), 1);
    const facts = corrected ? [corrected] : extractClause(clause, draft, today, implied, afterWeight, summary);
    afterWeight = facts.some(p => p.field === 'weight');
    for (const patch of facts) {
      patches.push(patch);
      draft = applyPatch(draft, patch, unlocked).draft;
    }
  }
  return words.length ? patches : extractClause(phrase, draft, today, undefined, afterWeight);
}

function excluded(text: string) {
  text = company(text).replace(/\b(?:got|came|climbed|were|was) (?:back )?(?:on|onto|to) (?:the )?boat$/, ' ');
  text = text.replace(/\b(?:no|without) (?:a )?(?:current|surge|waves|problems|issues)\b/g, '');
  return [
    /\b(?:booked|skipped|skip|decided against|briefed|agreed on|chart|scratched|ruled out|canned|others|wife|husband|mate|sister|brother|video|podcast|youtube|what|how|can we|for sale|cancelled|canceled|called off|aborted|better than|worse than|film|movie|documentary|on the chart)\b/,
    /\b(?:from (?:the )?(?:shore|boat|beach|pier)|on (?:the )?(?:boat|beach)|at (?:the )?(?:aquarium|zoo)|before (?:the )?dive|after (?:the )?dive)\b/,
    /\b(?:never|not|without|no|none|nothing|cannot|(?:did|was|were|is|are|has|have|had|do|does|ca|wo|could|would|should)n['’]?t)\b/,
    /\b(?:if|would|could|should|might|maybe someday|will|going to|gonna|tomorrow|next|someday|plan(?:s|ned|ning)?|wish(?:ed|es)?|hop(?:e|ed|ing)|want(?:ed)?|intend(?:ed)?|supposed to)\b|['’](?:ll|d)\b/,
    /\b(?:last|previous|prior|earlier|other|first|second|another) (?:\w+ )?dive\b|\blast (?:time|week|month|year)\b/,
    /\b(?:he|she|they|his|her|their|other divers?)\b|(?<!today)['’]s (?:max|average|depth|dive|tank|suit|pressure|visibility)\b/,
    /(?:^| )(?:my |our |the |a )?(?:buddy|guide|instructor|divemaster|diver|partner|friend)\b/,
    /\b(?!(?:i|we|and|but|air|gas|pressure|temp|temperature|water|depth|computer|gauge|tank|barely|almost|meters|metres|feet|bar|psi|minutes|also|actually|just|then|so|yesterday|today|finally|both|only)\b)[a-z]+ (?:made|hit|reached|went|dove|spent|logged|dived|saw|wore|used|stayed|got down|started with|surfaced with)\b/,
    /\bi think\b|\btoo (?:cold|warm|hot|deep|shallow)\b/,
    /\b(?:interval|on the surface|at the surface|waited|waiting)\b/,
    /\b(?:ride|trip|drive|ferry|transit|getting there|getting back|drove|driving|travel\w*|journey|crossing|commute|sailed|boat took|took us (?!to \d)|to (?:get|reach|arrive)|(?:from|to) (?:the )?(?:site|dock|marina|harbou?r|pier|port))\b/,
  ].some((pattern) => pattern.test(text));
}

function place(name: string) {
  return /^(?:\d+ )?\p{Lu}[\p{L}’'-]*(?: (?:(?:of|the|de|la|del|and|el|van|der) )*\p{Lu}[\p{L}’'-]*)*$/u.test(name)
    && !/\b(?:january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|noon|midnight|dawn|dusk|today|yesterday|solo|twice|early|deep|again|there|here|with)\b/i.test(name);
}

function extractClause(
  phrase: TranscriptPhrase,
  draft: DiveDraft,
  today: Date | string,
  implied?: 'meters' | 'feet',
  afterWeight = false, summary = false,
): FieldPatch[] {
  const patches: FieldPatch[] = [];
  const raw = phrase.text;
  if (/\b(?:no deco|our stop|their stop|stop at depth)\b/i.test(raw)) return [];
  // Remove stop and transit measurements before searching for dive values.
  const text = normalizeWords(raw)
    .replace(/^no actually /, 'actually ')
    .replace(/^(?:(?:okay|um|uh|well|so|right) )+/, '')
    .replace(/\b(?:at \d+(?:\.\d+)? ?(?:meters?|metres?|feet|ft|m) for (?:a |our |the )?)?(?:(?:at|for|of) )?\d+ ?(?:minutes?|mins?|seconds?|meters?|metres?|feet|ft|m) (?:at |on |for |of )?(?:the |a )?(?:safety |deco )?(?:stops?|ascent|descent)\b(?: at \d+ (?:meters?|feet|ft|m))?/g, ' ')
    .replace(/\b(?:safety stops?|stops?|stopped|ascent|descent|deco)\b(?: (?:was|took|lasted|safety|stop|stops|at|of|for|about|around|depth|time|a|to|down|went|only|just|\d+(?:\.\d+)?(?:m|ft)?|minutes?|mins?|seconds?|meters?|metres?|feet|ft|m)\b)*/g, ' ');
  if (raw.includes('?') || excluded(text.replace(/could (?:(?:barely|hardly|only|just) )?see/g,'see'))) return [];
  function add<K extends FieldId>(
    field: K,
    value: Extract<FieldPatch, { field: K }>['value'],
    source?: string,
    after = 0,
  ) {
    patches.push({
      field,
      value,
      phraseId: phrase.id,
      wordIds: align(after ? { ...phrase, words: phrase.words.slice(after) } : phrase, field, source ?? value, today),
    } as FieldPatch);
  }
  if (/^(?:(?:we|i) did a )?night dive\b/.test(text)) add('diveTypes', 'night');
  const date = text.match(/\b(day before yesterday|yesterday|today)\b/);
  if (date)
    add('date', localDate(today, date[1] === 'today' ? 0 : date[1] === 'yesterday' ? 1 : 2));

  const weekday = text.match(/\blast (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (weekday && !date) {
    const day = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ').indexOf(weekday[1]);
    const now = new Date(localDate(today) + 'T12:00:00');
    add('date', localDate(today, (now.getDay() - day + 7) % 7 || 7), weekday[0]);
    const named = raw.match(/\b(?:dove|dived) (?:at )?([A-Z][a-z]+(?: [A-Z][a-z]+){0,3}) last /);
    if (named && place(named[1])) add('siteName', named[1]);
  }
  const outing = raw.match(/\b[Ww]ith my instructor [A-Z][a-z]+ at ([A-Z][a-z]+(?: [A-Z][a-z]+){0,4}) in ([A-Z][a-z]+(?: [A-Z][a-z]+){0,3}) this morning[.!?]?$/);
  if (outing && !date) add('date', localDate(today), 'this morning');
  const site = outing ?? raw.match(
    /\b(?:dove|dived) (?:at )?([\p{L}\d’' -]+?) in (?:the )?([\p{L}\d’' -]+?)(?= (?:with|at|on|yesterday|today|this|last|and we)\b|[,.!?;]|$)/iu,
  );
  if (site && place(site[1]) && place(site[2])) {
    add('siteName', site[1]);
    add('location', site[2]);
  }
  for (const match of raw.matchAll(/\b[Ww]ith (?:my (?:buddy|instructor) )?([A-Z][a-z]+)(?: and ([A-Z][a-z]+))?(?=[,.!?]|$| and | at | in )/g)) {
    for (const name of match.slice(1)) {
      if (name && place(name) && !/^(Air|Nitrox|Visibility|Water|Reef|Sharks|Turtles)$/.test(name)) add('buddies', name);
    }
  }

  const fragments = raw.split(/,(?!\d{3}\b)/).map(normalizeWords)
    .flatMap(part => part.split(/(?<=(?:wet|dry) ?suit) (?=\d+(?:\.\d+)? ?(?:kg|kgs|kilograms?|kilos?|lbs?|pounds?)$)/));
  if (correctionCue.test(text)) {
    fragments[0] = fragments[0].replace(correctionCue, '').trim();
    if (!fragments[0]) fragments.shift();
  }
  const clock = text.match(
    /\b(?:dropped in|started|start time|entered(?: the water)?|splashed|dove|dived|in the water) (?:(?:at|around|by|was) )?([01]?\d|2[0-3]):([0-5]\d)(?: ?([ap])\.?m)?\b/,
  );
  if (clock && measurementContext(clock)) {
    const hour = clock[3] ? (+clock[1] % 12) + (clock[3] === 'p' ? 12 : 0) : +clock[1];
    add('startTime', String(hour).padStart(2, '0') + ':' + clock[2]);
  }

  function measurementContext(m: RegExpMatchArray) {
    const before = text.slice(0, m.index).trim();
    return !before || /(?:^| )(?:and|then|actually|but|i|we|my|our|the|we only|i only|we reached a|i reached a|got|we got|i got|this dive|meters?|metres?|feet|ft|bar|psi|minutes?|\d+m)$/.test(before)
      || fragments.some((part) => part.startsWith(m[0]));
  }
  const used = new Map<string, string[]>();
  for (const fact of quantities(text, draft, implied, summary, fragments)) {
    const last = phrase.words.findIndex(w => w.id === used.get(fact.source)?.at(-1));
    add(fact.field, fact.value, fact.source, last + 1);
    used.set(fact.source, patches.at(-1)!.wordIds);
  }

  // Unlabelled gear and gas require a list entry or a first-person use cue.
  const useCue = /^(?:(?:but|then|however) )?(?:(?:i|we) )?(?:wore|wearing|used|using|(?:dove|dived) (?:with|in|on)|(?:was|were) (?:wearing|in|on)|breathed|breathing) /;
  const equipment = fragments.filter(part => {
    const item = part.replace(useCue, '').replace(/^(?:(?:gas|mix|oxygen|o2|suit) (?:was )?|on )/, '');
    if (!useCue.test(part) && !/^(?:an? |my )?(?:(?:\d+(?:[./]\d+)? ?(?:mm|mils?|millimet(?:er|re)s?)? )?(?:wet ?suit|dry ?suit|shorty|rash ?guard)|(?:nitrox|eanx?) ?\d{2,3}(?: ?(?:%|percent))?|\d{2,3} ?(?:%|percent)|(?:regular |compressed )?air)$/.test(item)) return false;
    return /^(?:an? |my )?(?:\d|wet ?suit\b|dry ?suit\b|shorty\b|rash ?guard\b|nitrox|eanx?|(?:regular |compressed )?air\b)/.test(item);
  });
  const gear = equipment.join(', ');
  const gas =
    gear.match(/\b(?:nitrox|eanx?) ?(\d{2}|100)\b/) ??
    (/^(?:\d{2}|100) ?(?:percent|%)$|\b(?:oxygen|nitrox|mix|gas|o2)\b/.test(gear)
      ? gear.match(/\b(\d{2}|100) ?(?:percent\b|%)/)
      : null);
  if (gas && +gas[1] >= 21) add('oxygenPercent', +gas[1], gas[0]);
  else if (
    equipment.includes('air') || /^(?:air|on air)$|\b(?:on|breathing|gas was|using|used) (?:regular |compressed )?air\b/.test(
      gear,
    )
  )
    add('oxygenPercent', 21);

  const mass = /(\d+(?:\.\d+)?) ?(kg|kgs|kilograms?|kilos?|lbs?|pounds?)/;
  const gearList = patches.some(p => p.field === 'maxDepth') || equipment.some(part =>
    /\b(?:wet ?suit|dry ?suit|nitrox|eanx?\d*|on air)\b/.test(part),
  );
  const weightCue = /^(?:(?:dive )?weights?|ballast|lead|(?:i |we )?(?:wore|dived with|dove with)|.*\b(?:wet ?suit|dry ?suit|mils?) and) (?:(?:was|were|of) )?/;
  const labelledWeight = new RegExp(weightCue.source + mass.source + '(?: of lead| of weights)?$');
  const lead = new RegExp('^(?:(?:i |we )?used )?' + mass.source + ' (?:of lead|of weights|weights)$');
  const bareMass = new RegExp('^' + mass.source + '$');
  const usedWithSuit = new RegExp('^(?:(?:i |we )?used )' + mass.source +
    ' and (?:a )?\\d+(?:\\.\\d+)? ?(?:mm|mils?) (?:shorty|wet ?suit|dry ?suit)$');
  const correction = afterWeight
    ? text.match(new RegExp('^sorry ' + mass.source + '$'))
    : null;
  const weight = correction ?? text.match(usedWithSuit) ?? fragments.map((part) => {
    const labelled = equipment.includes(part) || /^(?:dive )?(?:weights?|ballast|lead) /.test(part);
    const listedMass = gearList;
    return (labelled ? part.match(labelledWeight) : null) ?? part.match(lead) ??
      (listedMass ? part.match(bareMass) : null);
  }).find(Boolean);
  if (weight)
    add('weight', { value: +weight[1], unit: weight[2].startsWith('k') ? 'kilograms' : 'pounds' });
  const suit = equipment.map(part => part.match(
    /\b(?:(\d+(?:\.\d+)?(?:\/\d+)?) ?(mm|mils?|millimet(?:er|re)s?)? )?(wet ?suit|dry ?suit|shorty|rash ?guard)\b/,
  )).find(Boolean);
  const mil = gear.match(/\bwore (?:a )?(\d+(?:\.\d+)?) mils?(?= and |$)/);
  if (!suit && mil) add('exposureSuit', mil[1] + ' mm wetsuit', mil[0].replace(/^wore (?:a )?/, ''));
  if (suit) {
    const [, thickness, unit, kind] = suit;
    if (thickness && (unit || thickness.includes('/'))) {
      const suffix = suit[0].startsWith(thickness + 'mm ') ? 'mm' : ' mm';
      add('exposureSuit', thickness + suffix + ' ' + kind, suit[0]);
    } else add('exposureSuit', kind);
  }

  const sighting = text.match(/^(?:(?:but|then|today|yesterday|this dive|on this dive|underwater) )?(?:(?:we|i) )?(?:saw|seen|spotted|encountered|swam with|sightings|there was|there were) (.+)$/);
  const observation = /^(?:loads of|an?) /.test(text) && !raw.includes(',');
  if ((sighting || observation) && !/\b(?:last night|before|after|from shore|from the boat|on the boat|aquarium|zoo|video|tv|television|movie|photo|screen|online)\b/.test(text)) {
    const animal = /^(?:(?:loads of|a|an|the|some|several|another|large|small|big|huge|baby|\d+) )*(\b(?:(?:(?:blacktip |whitetip )?reef |nurse |tiger |lemon |whale |hammerhead )?sharks?|potato cod|oceanic whitetip(?: sharks?)?|napoleon wrasse|(?:green |sea |hawksbill )?turtles?|manta rays?|eagle rays?|octopus(?:es)?|dolphins?|moray eels?|barracudas?|nudibranchs?|stingrays?|lionfish|seahorses?|cuttlefish|clownfish)\b)(?= *(?:$|in the (?:blue|shallows)$|underwater$|at depth$|on this dive$|(?:swimming|passing|cruising|under (?:a|the) ledge$|near the reef|at \d+ ?(?:meters?|feet|m))\b))/;
    const list = observation ? raw : raw.split(/\b(?:saw|seen|spotted|encountered|swam with|sightings|there was|there were)\b/i)[1] ?? '';
    for (const item of list.split(/,|\band\b/i)) {
      const match = normalizeWords(item).match(animal);
      if (!match || (observation && match[0] !== text)) continue;
      const name = match[1];
      add('marineLife', name[0].toUpperCase() + name.slice(1));
    }
  }
  return patches;
}
