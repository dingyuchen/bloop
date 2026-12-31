import { company } from './company.ts';
import type { DiveSite, SiteCandidate, SiteContext, SiteMatcher, SiteMention } from './contracts';

function clean(s: string) {
  return s.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f’']/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function sound(s: string) {
  return s
    .replace(/ph/g, 'f')
    .replace(/qu|ck|ch/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cgq]/g, 'k')
    .replace(/d/g, 't')
    .replace(/b/g, 'p')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/ght|th/g, 't')
    .replace(/sh/g, 's')
    .replace(/e$/, '')
    .replace(/h/g, '')
    .replace(/[aeiouyw]+/g, 'a')
    .replace(/(.)\1+/g, '$1');
}

let row = new Uint16Array(64);
function similarity(a: string, b: string) {
  if (a === b) return 1;
  const n = a.length,
    m = b.length;
  if (!n || !m || n > 2 * m || m > 2 * n) return 0;
  if (m >= row.length) row = new Uint16Array(m + 1);
  for (let j = 0; j <= m; j++) row[j] = j;
  for (let i = 1; i <= n; i++) {
    let prev = i - 1;
    row[0] = i;
    for (let j = 1; j <= m; j++) {
      const old = row[j];
      row[j] = Math.min(old + 1, row[j - 1] + 1, prev + Number(a.charCodeAt(i - 1) !== b.charCodeAt(j - 1)));
      prev = old;
    }
  }
  return 1 - row[m] / Math.max(n, m);
}

function key(text: string) {
  const raw = clean(text);
  return { raw, phone: sound(raw) };
}

type Key = ReturnType<typeof key>;

function compare(a: Key, b: Key) {
  return .65 * similarity(a.phone, b.phone) + .35 * similarity(a.raw, b.raw);
}

function location(s: DiveSite) {
  return s.area && s.area !== s.country ? s.area + ', ' + s.country : s.country;
}

type Entry = {
  name: string;
  id: string | null;
  loc: string | null;
  places: Key[];
  form: Key;
  spelling: string;
};

type Span = {
  form: Key;
  end: number;
  place: Key | null;
  from: number;
  bonus: number;
};

function grams(s: string) {
  const out = new Set<number>();
  for (let i = 1; i < s.length; i++) out.add(s.charCodeAt(i - 1) * 128 + s.charCodeAt(i));
  return out;
}

// Check the remaining sounds separately when a common edge inflates the score.
const common = /^(abu|ras|shaab|koh|hin|reef|point|wall|rock|bay|uss|ss|maru|wreck|island|channel|pier|pinnacle|shoal|garden|gardens|cape|the|mv|htms)$/;
function distinctive(query: Key, name: string, supported: boolean) {
  if (query.raw.replace(/\D/g, '') !== clean(name).replace(/\D/g, '')) return false;
  const parts = name.split(/[\s-]+/).map(clean).filter(Boolean);
  let a = query.raw;
  while (parts.length > 1 && a.startsWith(parts[0]))
    a = a.slice(parts.shift()!.length);
  while (parts.length > 1 && a.endsWith(parts[parts.length - 1]))
    a = a.slice(0, -parts.pop()!.length);
  if (a === query.raw) {
    const form = key(name);
    // Articles and stray initial sounds can be fused into the first word.
    if (supported && parts.length > 1 && form.phone.length >= 7
      && query.phone.endsWith(form.phone.slice(1)) && query.phone.length <= form.phone.length + 2) return true;
    return !parts.some(p => common.test(p) && query.raw.includes(p))
      && (query.phone === form.phone || compare(query, form) >= (supported && form.phone.length >= 7 ? .75 : parts.length > 1 ? .78 : .86));
  }
  const b = parts.join('');
  if (a === b) return true;
  // Opposite directions can sound nearly identical after vowel folding.
  if (/^(east|west|north|south|ost|oost|nord|sud|zuid)(ern)?$/.test(b)) return false;
  if (supported && a.length === 1 && sound(a) === sound(b)[0]
    && query.phone.length >= 8 && query.phone === key(name).phone) return true;
  if (supported && query.raw.length >= 8 && compare(query, key(name)) >= .77
    && !common.test(b) && a[0] === b[0] && sound(a)[0] === sound(b)[0]
    && (sound(a) === sound(b) || (a.length >= 4 && similarity(sound(a), sound(b)) >= .6))) return true;
  if (a.length < 3 || b.length < 3) return false;
  const left = key(a), right = key(b);
  if (left.phone === right.phone && similarity(a, b) >= .5) return true;
  return compare(left, right) >= (supported && left.phone.length >= 5 ? .72 : .79)
    && similarity(a, b) >= .55;
}

const ordinary = /^(the)?(morning|afternoon|evening|van|wind|fog|shade|waves|surf|shallows|water|sea|ocean|december|january|february|march|april|may|june|july|august|september|october|november|there|rain|dark|sun|cold|current|boat|pool|a?drysuit|a?wetsuit|buoyancy|navigation|survival|passage)$/;
// One-word names that are also everyday words need a place beside them.
const everyday = /^(the)?(alligator|alternatives|aluminium|amphore|arroyo|aurora|balcony|bonsai|boulders|bounty|brothers|canyons?|cashmere|castle|chapel|channel|circus|citrine|cleavage|clipper|container|crater|crosses|cuckoo|defiance|deliverance|dredger|elephants|emerald|explore|fairyland|gantry|grassland|gutters|heaven|invisibles|islands|labyrinth|lagoon|ledges|legend|liberty|lighthouse|mandolin|mangrove|mayhem|midship|mirror|montana|mushrooms|nirvana|noodles|northwestern|nursery|panorama|phoenix|pinnacle|pipeline|plazas|police|pottery|pyramids|quarry|saddle|seafarer|sentinel|shamrock|skiffs|skylight|strick|valley|vertigo|waterfall|wellington|wildcat)$/;

export function createSiteMatcher(sites: DiveSite[]): SiteMatcher {
  const frequency = new Map<string, number>();
  for (const site of sites) for (const word of new Set(site.name.split(/[\s-]+/).map(clean)))
    frequency.set(word, (frequency.get(word) ?? 0) + 1);
  const descriptive = /^(corner|zone|north|south|east|west|upper|lower|outer|inner|small|big|little|great|deep|shallow|old|new|red|blue|green|black|white|coral|drop|off|house|cathedral|aquarium|canyon|cave|hole|lagoon|arch|tunnel|pool|sand|sandy|beach|shark|turtle|manta|drift|anchor|wreck|rocks|reefs|dropoff|housereef|of|and)$/;
  function generic(name: string) {
    return name.split(/[\s-]+/).map(clean).every(w =>
      !w || common.test(w) || descriptive.test(w) || (frequency.get(w) ?? 0) >= 15);
  }
  const entries: Entry[] = [];
  const index = new Map<number, number[]>();
  const exact = new Map<string, number[]>();
  const places = new Map<string, Key>();

  function place(s: string) {
    let k = places.get(s);
    if (!k) places.set(s, k = key(s));
    return k;
  }
  type Place = { form: Key; label: string | null };
  const phonetic = new Map<string, number[]>();
  const geography = new Map<string, Place>();
  // Nearby towns can confirm a site, but are too numerous for standalone fuzzy lookup.
  const regions = new Set<string>();
  function register(text: string, label: string, region = true) {
    const form = place(text);
    const prev = geography.get(form.raw);
    if (!prev || (region && !regions.has(form.raw))) geography.set(form.raw, { form, label });
    else if (region === regions.has(form.raw) && prev.label && clean(prev.label) !== clean(label)) prev.label = null;
    if (region) regions.add(form.raw);
  }
  function resolve(k: Key | null, context: SiteContext) {
    if (!k || ordinary.test(k.raw) || k.raw.length < 3) return null;
    const direct = geography.get(k.raw);
    if (direct) return direct.label ? direct : null;
    const history = [context.location, ...context.past.map(p => p.location)];
    const local = new Set(history.flatMap(l => l ? [clean(l), clean(l.split(',')[0])] : []));
    let best: Place | null = null, high = 0, second = 0;
    for (const p of geography.values()) {
      const f = p.form;
      if (Math.abs(f.phone.length - k.phone.length) > 2) continue;
      const supported = local.has(f.raw);
      if (!supported && !regions.has(f.raw)) continue;
      const score = (supported ? .1 : 0) + compare(k, f) + (k.raw.slice(-2) === f.raw.slice(-2) ? .06 : 0);
      if (score > high) {
        second = high;
        high = score;
        best = p;
      } else second = Math.max(second, score);
    }
    if (!best?.label || high - second < .03) return null;
    const f = best.form;
    if (local.has(f.raw) && compare(k, f) >= .72) return best;
    const spelling = similarity(k.raw, f.raw);
    const sameSound = k.phone === f.phone && (
      (k.raw.length >= 5 && spelling >= .8) ||
      (k.phone.length >= 5 && spelling >= .4 && k.raw.at(-1) === f.raw.at(-1)));
    const close = k.raw.length >= 7 && spelling >= .85 && high >= .82;
    const droppedVowel = k.raw.length >= 5 && f.raw.slice(1) === k.raw && f.phone === 'a' + k.phone;
    const closeSound = k.phone.length >= 6 && k.phone.slice(0, 5) === f.phone.slice(0, 5) && similarity(k.phone, f.phone) >= .85 && spelling >= .55;
    return sameSound || close || droppedVowel || closeSound ? best : null;
  }
  for (const site of sites) {
    register(site.country, site.country);
    if (site.area) register(site.area, location(site));
    for (const p of site.places) register(p, p + ', ' + site.country, false);
    const loc = location(site);
    const region = [site.country, site.area, ...site.places, loc].filter(Boolean).map(p => place(p!));
    for (const name of [site.name, ...site.aliases]) {
      const form = key(name);
      if (!form.raw) continue;
      const i = entries.length;
      entries.push({ form, spelling: name, name: site.name, id: site.id, loc, places: region });
      if (!exact.has(form.raw)) exact.set(form.raw, []);
      exact.get(form.raw)!.push(i);
      if (!phonetic.has(form.phone)) phonetic.set(form.phone, []);
      phonetic.get(form.phone)!.push(i);
      for (const g of grams(form.phone)) {
        if (!index.has(g)) index.set(g, []);
        index.get(g)!.push(i);
      }
    }
  }
  // Countries override towns.
  for (const site of sites) {
    const form = place(site.country);
    geography.get(form.raw)!.label = site.country;
  }
  const scores = new Float32Array(entries.length);

  function rank(spans: Span[], context: SiteContext, limit: number) {
    const local = context.location ? key(context.location) : null;
    const past = new Set<string>();
    const pool = new Set<Entry>();
    for (const p of context.past) {
      const form = key(p.siteName);
      const matches = exact.get(form.raw)?.map(i => entries[i]).filter(e => !p.location || e.places.some(k => k.raw === clean(p.location!)));
      if (matches?.length) {
        for (const e of matches) {
          pool.add(e);
          past.add(e.name + '|' + e.loc);
        }
      } else {
        pool.add({
          form,
          spelling: p.siteName,
          name: p.siteName,
          id: null,
          loc: p.location || null,
          places: p.location ? [key(p.location)] : []
        });
        past.add(p.siteName + '|' + (p.location || null));
      }
    }
    // Always retain exact aliases.
    scores.fill(0);
    for (const span of spans) for (const i of exact.get(span.form.raw) ?? []) pool.add(entries[i]);
    const query = spans[spans.length - 1].form;
    for (const g of grams(query.phone)) {
      const ids = index.get(g);
      if (!ids) continue;
      const weight = Math.log(1 + entries.length / ids.length);
      for (const i of ids) scores[i] += weight;
    }
    const best: { i: number; value: number }[] = [];
    const count = Math.max(80, limit);
    for (let i = 0; i < scores.length; i++) {
      if (!scores[i]) continue;
      const value = scores[i] / (4 + entries[i].form.phone.length);
      if (best.length === count && value <= best[count - 1].value) continue;
      let j = best.length;
      while (j && best[j - 1].value < value) j--;
      best.splice(j, 0, { i, value });
      if (best.length > count) best.pop();
    }
    for (const { i } of best) pool.add(entries[i]);
    type Hit = { entry: Entry; span: Span; score: number; name: number; known: boolean };
    const hits = new Map<string, Hit>();
    for (const entry of pool) {
      const id = entry.name + '|' + entry.loc;
      const known = past.has(id);
      function region(k: Key | null) {
        let max = 0;
        if (k) for (const p of entry.places) max = Math.max(max, compare(k, p));
        return max;
      }
      const home = region(local);
      for (const span of spans) {
        const name = compare(span.form, entry.form);
        if (name < .66 && (name < .55 || similarity(span.form.phone, entry.form.phone) < .8)) continue;
        const geo = span.place ? region(span.place) : home;
        const canonical = name === 1 && clean(entry.name) === span.form.raw;
        const score = name + (canonical ? .04 : 0) + span.bonus + (span.place || local ? .45 * (Math.max(.36, geo) - .56) : 0) + (known ? .2 : 0);
        if (score > (hits.get(id)?.score ?? 0)) hits.set(id, { entry, span, score, name, known });
      }
    }
    const sorted = [...hits.values()].sort((a, b) => b.score - a.score);
    const resolved = new Map<Key, Place | null>();
    const candidates: SiteCandidate[] = [];
    const seen = new Set<string>();
    let confident = false;
    let locationMatch: Place | null = null;
    for (const h of sorted) {
      const {
        entry,
        score,
        name,
        span,
        known
      } = h;
      if (seen.has(clean(entry.name))) continue;
      seen.add(clean(entry.name));
      if (span.place && !resolved.has(span.place)) resolved.set(span.place, resolve(span.place, context));
      let spoken = span.place && (resolved.get(span.place) ?? null);
      // Prefer a strong site's region for uncertain place sounds.
      if (span.place && name >= .72 && !geography.has(span.place.raw)) {
        let high = .69;
        let nearby: Place | null = null;
        for (const form of entry.places) {
          const score = compare(span.place, form);
          if (score > high && form.phone.length >= 3) {
            nearby = geography.get(form.raw) ?? null;
            high = score;
          }
        }
        if (nearby?.label) spoken = nearby;
        else if (spoken && compare(span.place, spoken.form) < .93
          && !(span.place.phone.length >= 5 && span.place.phone === spoken.form.phone)) spoken = null;
      }
      if (!candidates.length) locationMatch = spoken;
      const target = spoken?.form ?? (!span.place ? local : null);
      const agrees = !!target && entry.places.some(p => p.raw === target.raw);
      const ambiguous = (!known && !agrees && generic(entry.spelling)) ||
        !!((span.place || local) && !agrees) ||
        sorted.some(x => clean(x.entry.name) === clean(entry.name) && x.entry.loc !== entry.loc && score - x.score < .075);
      const margin = score - (sorted.find(x => clean(x.entry.name) !== clean(entry.name))?.score ?? 0);
      const supported = name >= .9 || ((agrees || known) && (name >= .75 || margin > .2 && name >= .65 ||
        (span.form.phone === entry.form.phone && entry.form.phone.length >= 6)));
      const complete = !span.place || spoken || span.from > span.end || (name === 1 && span.bonus > 0);
      const collision = !candidates.length && sorted.some(x => x.entry.form.raw !== entry.form.raw
        && x.entry.form.phone === entry.form.phone && score - x.score < .09);
      const safe = !!complete && !candidates.length && (!target || agrees) && span.form.raw.length >= 4
        && (name === 1 ? margin > .015 && !collision
          : margin > (agrees || known ? .055 : .08) && supported && distinctive(span.form, entry.spelling, agrees || known));
      if (!candidates.length) confident = safe;
      // Preserve distinct subsite aliases.
      const display = entry.spelling !== entry.name && similarity(clean(entry.name), entry.form.raw) < .8
        ? entry.spelling : entry.name;
      candidates.push({
        siteName: display,
        siteId: ambiguous ? null : entry.id,
        location: ambiguous ? null : entry.loc,
        confidence: safe ? .99 : Math.max(.01, Math.min(.94, score * .78 + Math.min(.12, margin)))
      });
      if (candidates.length >= limit) break;
    }
    return { top: sorted[0], place: locationMatch, candidates, confident };
  }
  const introduced: SiteMatcher = {

    search(text, context, limit = 5) {
      if (limit <= 0 || !clean(text)) return [];
      const typed = clean(text);
      const here = context.location && clean(context.location);
      const found = new Map<string, SiteCandidate & { order: number }>();
      function add(siteName: string, spelling: string, loc: string | null, siteId: string | null, bonus: number) {
        const parts = spelling.split(/[\s-]+/).map(clean);
        const at = parts.findIndex((_, i) => parts.slice(i).join('').startsWith(typed));
        if (at < 0) return;
        const order = (at ? 1 : 2) + bonus + (loc && here && (clean(loc).includes(here) || here.includes(clean(loc))) ? 1 : 0) - parts.length / 100;
        const id = clean(siteName) + '|' + clean(loc ?? '');
        if (order > (found.get(id)?.order ?? 0)) found.set(id, { siteName, location: loc, confidence: at ? .8 : .9, siteId, order });
      }
      for (const past of context.past) add(past.siteName, past.siteName, past.location ?? null, null, .5);
      for (const e of entries) add(e.name, e.spelling, e.loc, e.id, e.spelling === e.name ? 0 : -.5);
      if (found.size) return [...found.values()].sort((a, b) => b.order - a.order).slice(0, limit)
        .map(({ order: _, ...candidate }) => candidate);
      // Nothing is spelled like this, so offer names that sound like it, wherever they are.
      return rank([{ form: key(text), end: 0, from: 0, place: null, bonus: 0 }], { past: context.past }, limit).candidates;
    },

    find(words, context): SiteMention | null {
      const w = words.map(clean);
      // Preserve indexes for fused speech.
      if (w[0] === 'we' && /^dove./.test(w[1])) w.splice(0, 2, 'dove', w[1].slice(4));
      const text = w.join(' ');

      // A region can precede the actual dive. Keep both original spans.
      const route = text.match(/^(?:(?:okay|so|today|yesterday|this morning) )*(?:we |i )?(?:went out to|(?:dove|dived)(?: with \w+)? in) (?:the )?([a-z ]+?) (?:and (?:we |i )?(?:dove|dived)|at) (.+)$/);
      if (route) {
        const offset = w.length - route[2].split(' ').length;
        const region = route[1];
        const from = text.slice(0, text.indexOf(' ' + region + ' ')).split(' ').length;
        const regionKey = key(region);
        const place = resolve(regionKey, context)?.label;
        if (!place) return null;
        const tail = words.slice(offset);
        // Divers often omit a trailing "Reef". Expand only with geographic support.
        const name = key(route[2]).raw;
        const reef = !exact.has(name) && name.length >= 6 && !generic(route[2]) &&
          exact.get(name + 'reef')?.some(i => entries[i].places.some(p => p.raw === regionKey.raw));
        const match = this.find(['dived', ...tail, ...(reef ? ['reef'] : [])], { ...context, location: region });

        if (match?.siteSpan && !match.locationSpan) {
          const [a,b] = match.siteSpan;
          return { ...match, siteSpan: [offset+a-1,Math.min(words.length, offset+b-1)], locationSpan: [from,from+region.split(' ').length], location: place };
        }
      }
      const casual = /^(?:(?:okay|so|well|just|today|yesterday|this morning|this afternoon|finally|we|i) )*(did|it was|today was|dive (?:one|two|three|\d+) was|ended up diving)\b/;
      const cue = /\b((the|our|my|todays) ((first|second|last) )?(dive site|site|dive)( today| ever)? was|went diving|finished diving|jumped in at|were at|was at|did (a|one|two|three|\d+) (drift |night |boat |shore )?dives?|went to|dove|dived|diving|(first|second|third|last|\d+(st|nd|rd|th)) dive( ever)?|(dive )?site was|site|dive was|(actually|no) it was|but today was)\b/;
      const at = text.lastIndexOf(' but ') + 1;
      const relaxed = casual.exec(text);
      const lead = at && cue.exec(text.slice(at)) || (relaxed?.[1] !== 'did' && relaxed) || cue.exec(text) || relaxed || /^night dive(?= on | at | in )/.exec(text);
      const informal = !!relaxed && (lead === relaxed || lead?.[0] === 'was at');
      const weak = /were at|was at|went to/.test(lead?.[0] ?? '');
      let listedOnly = informal || weak || /it was|^site$/.test(lead?.[0] ?? '');
      let start = 0;
      if (!lead && (/^(at|in|on|from|with|the|a|an) /.test(text) || /\b(i|we|our|my|they|he|she|it|dives?|went|jumped|were|was|did|can|is|are)\b/.test(text))) return null;
      if (lead) {
        const before = lead.input.slice(0, lead.index).replace(/\b(so|um|uh|okay|well|then|right|just|and|today|yesterday|this morning|but) /g, '');
        if (!informal && before && !/\b(i|we|our|my) $/.test(before) && !(before === 'the ' && lead[0] === 'site was')) return null;
        if (lead[0].endsWith(' at') && /last (year|month|trip|season)/.test(before)) return null;
        start = text.slice(0, text.length - lead.input.length + lead.index + lead[0].length).split(' ').length;
        if (w[start] === 'with') {
          start = w.indexOf('at', start);
          if (start < 0) return null;
        }
        if (w[start] === 'was') start++;
        // A dive number or activity alone can introduce a comment rather than a name.
        if (/dives?( ever)?$|^diving$/.test(lead[0]) && !/^(at|on|in|a|an|that)$/.test(w[start]))
          listedOnly = true;
        if (/^(at|to|that|on)$/.test(w[start])) start++;
        if (w[start] === 'the' && !w.slice(start, start + 12).some((_, i) => exact.has(w.slice(start, start + i + 1).join('')))) start++;
      }
      const explicit = lead && !listedOnly;
      if (/^\d+:\d+/.test(words[start]) || /^(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|\w+teen|eleven|twelve|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|and) )+(?:bars?|psi|met(?:er|re)s?|m|feet|foot|ft|min(?:ute)?s?|degrees?|am|pm)\b/.test(w.slice(start).join(' '))) return null;
      let end = start;
      while (end < w.length && !(w[end] === 'down' && w[end + 1] === 'to') && end - start < 12 && !/^(with|but|again|yesterday|today|tomorrow|for|max|depth|last|this|then|visibility|minutes?|meters?|buddy)$/.test(w[end]) && !(/^\d+$/.test(w[end]) && /^minutes?|meters?/.test(w[end + 1]))) end++;
      if (end === start + 1 && /^(great|good|nice|beautiful|amazing|deep|crowded|cancelled|canceled)$/.test(w[start])) return null;
      const whole = w.slice(start, end).join('');
      const listedWhole = exact.has(whole);
      if (end === start || !listedWhole && /^(air|nitrox|trimix|dawn|dusk|sunset|sunrise|noon|early|late|again|twice|near|from|here|there|together|around|before|after|during|offshore|only|once)$/.test(w[start])) return null;
      const spans: Span[] = [];
      const onlyPlace = (from: number): SiteMention | null => {
        if (w[from] === 'the') from++;
        const form = key(w.slice(from, end).join(''));
        if (!form.raw || ordinary.test(form.raw)) return null;
        if (!geography.has(form.raw) && /^(?:\d|(strong|heavy|cold|warm|rough|clear|low|bad|good|poor|full|my|our|some|very|light)$)/.test(w[from])) return null;
        if (/^(the|a|an)$/.test(w[from]) && !geography.has(form.raw)) return null;
        const p = resolve(form, context);
        return { siteSpan: null, candidates: [], confident: false, locationSpan: [from, end], location: p?.label ?? null };
      };
      if (lead?.[0] === 'night dive' && w.slice(start, start + 3).join(' ') === 'house reef in') return onlyPlace(start + 3);
      if (w[start] === 'in') return !explicit ? null : onlyPlace(start + 1);
      const tail = w.slice(start, end).join(' ');
      const narration = /^(along|off|down|right|left|back|through|into|under|over|past|really|super|relatively|incredibly|rather|slightly|very|quite|too|pretty|fairly|extremely|so|almost|just|straight|out|up|across|onto|alongside|via|within|towards?|behind|below|above|beside|between|beyond|inside|outside|away|further|far|much|more|less|deep|shallow|slowly|quickly|directly|mostly|close|parallel|by|without|until|against|beneath|to|on|at)\b/.test(tail);
      const article = /^an? .*\b(reef|wall|wreck|boat|beach|pier|channel|cave|rock|head|patch|swim|mooring|ledge|slope|drop|bit|little|lot|way|mile|hour|dive|site|spot|bay|point|tunnel|pinnacle|garden|island|bank|ridge|boulder|shoal|arch|lagoon|couple|few|drift|line|route|course|circle|loop|suit|tank|wreckage|stretch|distance)\b/.test(tail);
      const restricted = lead && (narration || article) && !listedWhole;
      if (restricted && !tail.includes(' in ') && !tail.includes(' and ')) return null;
      if (explicit && geography.has(whole) && !listedWhole) return onlyPlace(start);
      if (!explicit && /^(calm|rough|flat|choppy|stormy)(seas?|water|weather)$/.test(whole)) return null;
      for (let i = start + 1; i <= end; i++) {
        const delimiter = /^(and|an|in|at|on|near)$/.test(w[i]);
        const from = i + Number(delimiter) + Number(w[i] === 'in' && w[i + 1] === 'the');
        if (i < end && from >= end) continue;
        const form = key(w.slice(start, i).join(''));
        if (!(listedWhole && i === end && /^(a|an)$/.test(w[start])) && /^(a|an|the)?(nice|beautiful)?(reef|wreck|wall|rock|point|bay|pier|beach|channel|pinnacle|boat|shore|cave|site|hole|garden|island|morning|afternoon|night|dive|ocean|sea)?$/.test(form.raw)) {
          if (i === end || delimiter) return delimiter && explicit ? onlyPlace(from) : null;
          continue;
        }
        spans.push({
          form,
          end: i,
          from,
          place: i === end ? null : key(w.slice(from, end).join('')),
          bonus: delimiter ? .09 : words[i - 1].endsWith(',') ? .03 : 0
        });
      }
      if (!spans.length) return null;
      // Prefer explicit boundaries over short aliases.
      const first = spans.find(s => words[s.end - 1].endsWith(','));
      const split = spans.find(s => s.from > s.end && exact.has(s.form.raw) && w[s.end] === 'and')
        ?? spans.find(s => s.from > s.end && w[s.end] === 'in')
        ?? (first && exact.has(first.form.raw) ? first : undefined)
        ?? spans.find(s => s.place && (words[s.end - 1].endsWith(',') || s.from > s.end) && resolve(s.place, context));
      const { top, place: resolved, candidates, confident } = rank(split ? [split] : spans, context, 5);
      const chosen = split ?? top?.span ?? (explicit ? spans.at(-1) : undefined);
      if (!chosen || (!lead && first && (ordinary.test(first.form.raw) || /^(turtle|fish|shark)$/.test(first.form.raw)))) return null;
      const p = resolved ?? (!top ? resolve(chosen.place, context) : null);
      // An ASR split can turn the start of a listed name into ordinary words.
      if (restricted && !exact.has(chosen.form.raw) && !(confident && p && top?.entry.id)) {
        return article && explicit && w[chosen.end] === 'in' ? onlyPlace(chosen.from) : null;
      }
      const plausible = top && top.span === chosen;
      const listed = plausible && top.name >= .84 && chosen.form.raw.length >= 5
        && !ordinary.test(chosen.form.raw);
      if (weak && top && generic(top.entry.spelling) && (w[start - 1] === 'the' || w[start] === 'the') && !p && !top.known) return null;
      if (informal && top && generic(top.entry.spelling) && !top.known) return null;
      if (!lead && /^(?:aquarium|(?:house|coral)?reef|wreck|wall|cave|lagoon)$/.test(chosen.form.raw)) return null;
      if (listedOnly && (!listed || !top.entry.id || top.name < .9)) return null;
      if (!explicit && !listedOnly) {
        const comma = first === chosen;
        const exactPlace = chosen.place && geography.get(chosen.place.raw)?.label;
        const delimited = chosen.from > chosen.end;
        if (!comma && end < w.length && !/^\d+$/.test(w[end])) return null;
        if (!comma && chosen.place && !delimited) return null;
        // Short dictations can cross word boundaries. Require stronger evidence
        // for a fragment than for a name accompanied by a matching region.
        const near = top && (top.entry.id || top.known) &&
          (top.name >= .9 || confident || (p && top.name >= .72) ||
            (!chosen.place && end <= 3 && top.name >= .74 && chosen.form.phone.length >= 5 &&
              top.entry.form.phone.startsWith(chosen.form.phone) && top.entry.form.phone.length <= chosen.form.phone.length + 1));
        const nameOnly = !w.slice(0, chosen.end).some(word => /^(in|at|on|to|from|with)$/.test(word));
        const named = exactPlace && nameOnly && (comma || (w[chosen.end] === 'in' && chosen.end === 2 && generic(w[1])));
        if (!near && !named) return null;
        if (delimited && !p && !listed && !named) return null;
      }
      if (!explicit && !plausible && !p) return null;
      return {
        siteSpan: [start, chosen.end],
        locationSpan: chosen.place && !ordinary.test(chosen.place.raw) ? [chosen.from, end] : null,
        location: p?.label ?? null,
        candidates: plausible ? candidates : [],
        confident: !!plausible && confident
      };
    }
  };

  // Divers drop a ship's prefix or a trailing "Reef".
  function shortened(raw: string) {
    for (const full of ['ss' + raw, 'uss' + raw, 'mv' + raw, 'hms' + raw, 'htms' + raw, raw + 'reefs', raw + 'reef',
      ...(/.{6}wreck$/.test(raw) ? [raw.slice(0, -5), 'ss' + raw.slice(0, -5)] : [])]) {
      const ids = exact.get(full);
      if (ids) return ids;
    }
  }

  // Search contiguous catalogue keys independently of introductions. Only
  // rank a window once it has concrete name evidence.
  function spot(w: string[], context: SiteContext): SiteMention | null {
    const text = w.join(' ');
    if (/\b(?:is|are|sits|lies|read (?:that|about)|hotel|museum|drove|walked|sailed past)\b/.test(text)) return null;
    const dive = /\b(?:dived?|dives|dove|diving|splash|underwater|tank|got down|went down|descended|rolled in|surfaced|back from|bottom time|max(?:imum)?)\b/.test(text);
    const personal = dive || /\b(?:i|we|my|our|today|morning|yesterday|logged|back|got out|over at|back from|explored|meters?|metres?|minutes?|feet|bar|viz|depth)\b/.test(text);
    for (let size = Math.min(7, w.length); size > 0; size--) {
      for (let start = 0; start + size <= w.length; start++) {
        const end = start + size;
        const raw = w.slice(start, end).join('');
        if (raw.length < 6 || ordinary.test(raw)) continue;
        const listed = exact.get(raw) ?? exact.get('the' + raw) ??
          (dive && raw.length >= 7 && !everyday.test(raw) ? shortened(raw) : undefined);
        const heard = !listed && dive && raw.length >= 9 ? key(w.slice(start, end).join(' ')) : null;
        const ids = listed ?? (heard && phonetic.get(heard.phone));
        if (!ids) continue;
        const entry = entries[ids[0]];
        if (heard && similarity(raw, entry.form.raw) < .85) continue;
        if (generic(entry.spelling) && !dive &&
          (size < 2 || /^(?:the)?(?:house|coral|drop|garden|wall|aquarium)/.test(raw))) continue;
        if (/^(?:the)?(?:wall|aquarium|coralreef|reef|wreck|pier|rock|cave|point)$/.test(raw)) continue;
        let from = end;
        while (/^(?:in|over|at|near|off|by|the)$/.test(w[from])) from++;
        let to = Math.min(w.length, from + 5);
        while (to > from) {
          const region = w.slice(from, to).join('');
          if (ids.some(i => entries[i].places.some(k => k.raw === region))) break;
          to--;
        }
        const region = to > from ? key(w.slice(from, to).join(' ')) : null;
        if (!personal && !region) continue;
        if (size === 1 && !region && (generic(entry.spelling) || everyday.test(raw))) continue;
        const result = rank([{ form: heard ?? entry.form, end, from, place: region, bonus: 0 }], context, 5);
        if (result.confident) return {
          siteSpan: [start, end], locationSpan: region ? [from, to] : null,
          location: result.place?.label ?? null, candidates: result.candidates, confident: true,
        };
      }
    }
    return null;
  }

  return {
    search: introduced.search,
    find(words, context) {
      const w = words.map(clean);
      const text = w.join(' ');
      // What was seen there does not change where it was.
      const seen = words.findIndex((word, i) => i > 1 && (word.endsWith(',') || w[i] === 'and') && /^(?:(?:we|i) )?(?:saw|spotted)\b/.test(w.slice(i + 1, i + 3).join(' ')));
      if (seen > 0) return this.find(words.slice(0, seen + 1), context);
      const split = w.findIndex((word, i) => i > 0 && ((/[.!?;]$/.test(words[i - 1]) && /^(we|i|our|my|today)$/.test(word)) ||
        /^(but|so|however|whereas)$/.test(word) && /^(we|i|today|our|my)$/.test(w[i + 1])));
      if (split > 0) {
        const offset = split + Number(/^(but|so|however|whereas)$/.test(w[split]) && w[split + 1] !== 'today');
        const right = this.find(words.slice(offset), context);
        const shift = (s: [number, number] | null): [number, number] | null => s && [s[0] + offset, s[1] + offset];
        if (right) return { ...right, siteSpan: shift(right.siteSpan), locationSpan: shift(right.locationSpan) };
        if (/\b(?:cancelled|never got|called off|couldnt)\b/.test(text)) return null;
        return this.find(words.slice(0, split), context);
      }
      const narrative = text.replace(/\b(?:could (?:(?:barely|hardly|only|just) )?see|(?:timer|watch|computer) said)\b/g, '');
      if (!text || words.at(-1)?.endsWith('?') ||
        /\b(cancelled|canceled|called off|aborted|film|movie|documentary|video|youtube|podcast|footage|story about|read about|like|than|booked|skipped|tomorrow|would|should|could|might|want|wanted|plans?|planning|never|didnt|dont|not|will|hope|encountered|saw|spotted|seen|wish|wished|hoping|going to|next|used to|remember|if|said|asked|think|wonder|maybe|whether|have we|do we|what|where|why|when|how|did (we|i)|were we|was i)\b/.test(narrative)) return null;
      const match = introduced.find(words, context);
      if (match) return match;
      const others = company(text);
      if (/\b(?:filmed|story about|talked about|thinking|considering|supposed|might|last year|last trip|last season|decided against|couldnt|cant|cancelled|skipped|skip|planned|planning|intend|recommend|favourite|favorite|overrated|love|heard|read about|youtube|podcast|footage|dreamt|ruled out|canned|scratched|they|he|she|their|his|her|other group|sister|brother|wife|husband|later this|looks|reminded)\b/.test(others)) return null;
      if (/\b(?:buddy|guide|instructor)\b/.test(others) ||
        /\b(?!(?:we|i|just|today|yesterday|then|and)\b)\w+ (?:dove|dived|went diving)\b/.test(text)) return null;
      return spot(w, context);
    }
  };
}

export function positionLookup(sites: DiveSite[]) {
  const names = new Map<string, DiveSite[]>();
  const known = new Set<string>();
  const places = new Map<DiveSite, string[]>();
  for (const site of sites) {
    const parts = [site.country, site.area, ...site.places].map(p => clean(p || '')).filter(Boolean);
    places.set(site, parts);
    for (const part of parts) known.add(part);
    for (const name of new Set([site.name, ...site.aliases].map(clean))) {
      if (!name) continue;
      if (!names.has(name)) names.set(name, []);
      names.get(name)!.push(site);
    }
  }
  // The Red Sea governorate tag also names the wider diving region.
  known.delete(clean('Red Sea'));
  return (name: string, place?: string | null) => {
    const parts = place?.split(',').map(clean).filter(p => known.has(p)) ?? [];
    if (!parts.length) return;
    const matches = names.get(clean(name))?.filter(s => parts.every(p => places.get(s)!.includes(p)));
    if (matches?.length !== 1) return;
    const {id, latitude, longitude} = matches[0];
    if (latitude != null && longitude != null) return {id, latitude, longitude};
  };
}
