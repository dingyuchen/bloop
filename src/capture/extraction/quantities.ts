import type { DiveDraft, FieldPatch } from '../contracts';

// Keep the gaps between quantities so a label can precede or follow its value.
const quantity = /(?<![\w:/.])(?:(half an?|a full|an?|\d+) (?:hours?|hrs?)(?: (?:and )?(\d{1,2})\b(?! (?:meters?|bar|feet|degrees?))(?: ?min(?:ute)?s?)?)?|(\d+(?:\.\d+)?)(?: ?(meters?|metres?|m|feet|foot|ft|min(?:ute)?s?|bars?|psi|(?:degrees? |° ?)?(?:celsius|fahrenheit|c|f)|degrees?|°))?)(?![\w:/%])/g;
const lengthLabel = /\b(vis(?:ibility)?|viz|see|average|averaged|avg|mean|max(?:imum|ed)?|deepest|depth|deep|down to|went to)\b/;
const pressureLabel = /\b(start(?:ed|ing)?|initial|began|entered|went in|splashed|going in|beginning|entry|from|end(?:ed|ing)?|finished|surfaced|came (?:up|out|back)|coming out|got out|exit(?:ed)?|remaining|left|spare|back)\b/;

// A reading counts when the sentence is about the speaker's own dive: its
// subject is the diver or the dive, or there is nothing there but readings.
const opening = '^(?:(?:okay|so|um|uh|and|then|but|well|today|yesterday|actually) )*';
const foreign = new RegExp(opening + '(?:my|the|our|an?|this|that|another|some) (?:\\d+ ?(?:mm|mil|liters?|litres?|l) ?)?(?!(?:first|second|third|final|whole|entire|total|actual|max(?:imum)?|average|mean|deepest|deep|depth|bottom|dive|water|sea|ocean|vis|viz|visibility|temp|temperature|pressure|start|starting|initial|final reading|end|ending|gauge|computer|watch|timer|run|runtime|time|duration|tank|cylinder|gas|air|one)\\b)[a-z]');
const diver = new RegExp(opening + '(?:(?:we|i) (?:was|were)|(?:it|that|(?:this|the|my|our|todays|today s)(?: \\w+)? (?:one|dive)) (?:was|is))\\b');
const motion = /\b(?:came (?:up|out|back)|went|got|dropped|hit|reached|made|descended|sank|topped|bottomed|maxed|stayed|spent|underwater|under|down|lasted|dived?|dove|dives|diving|surfaced|in the water|total|deep|clocked|logged|managed|touched|ended|peaked|scraped|explored|splashed|cruised)\b/;
// "We peaked around 29 meters" and "my timer said 55 minutes" read straight into
// the value. "We rented a scooter for 40 minutes" has something else in between.
const direct = /\b(?:we|i|my (?:max |bottom )?(?:gauge|computer|watch|timer|runtime|run time|reading)|(?:initial|final|starting) reading) (?:(?!(?:saw|spotted|found|rented|hired|practi[cs]ed|waited|trained|walked|drove|chatted|watched|filmed|passed|a|the|our|my)\b)[a-z]+ ){1,5}$/;
const reads = /\b(?:saw|had|read|got|squeezed in) (?:about |around |maybe )?$/;
const filler = /\b(?:at|for|and|about|around|roughly|maybe|just|under|over|almost|nearly|only|a|an|of|or|so|in|with|by|on|all|total|today|to|then|like|probably|say|approximately|up|max|deep|long|okay|um|uh|well|we|i|did|had|it|was)\b/g;
const metres = (d: { value: number; unit: string }) => d.unit === 'feet' ? d.value * 0.3048 : d.value;
const bare = (part: string) => !part.replace(quantity, ' ').replace(filler, ' ').trim();
function subject(part: string, lead: string) {
  if (foreign.test(part) || /\b(?:ever|usually|normally|always|most days|typically|generally|feels|anything|prefer(?:red|ring)?|rated|good (?:down )?to|lets? (?:me|us)|in (?:winter|summer)|at home)\b/.test(part)) return 'other';
  if (bare(part) || diver.test(part) || motion.test(part)) return 'own';
  if (direct.test(lead) || (/\b(?:we|i)\b/.test(lead) && reads.test(lead))) return 'own';
  const units = [...part.matchAll(quantity)];
  return units.some(m => /^m(?:et|$)|^f(?:ee|oo|t)/.test(m[4] ?? '')) && units.some(m => m[1] || /^min/.test(m[4] ?? '')) ? 'own' : 'unclear';
}

export function quantities(text: string, draft: DiveDraft, implied?: 'meters' | 'feet', summary = false, fragments = [text]) {
  const parts = fragments.flatMap(f => f.split(/ (?:and|but|so|then|while) (?=(?:we|i|my|our|the|it|max|vis|viz|water|temp)\b)/));
  const matches = [...text.matchAll(quantity)];
  const facts: { field: FieldPatch['field']; value: FieldPatch['value']; source: string }[] = [];
  let length = implied ?? draft.maxDepth?.unit ?? draft.averageDepth?.unit;
  let pressure = draft.startPressure?.unit ?? draft.endPressure?.unit;
  for (const [i, m] of matches.entries()) {
    const prev = matches[i - 1];
    const before = text.slice(prev ? prev.index + prev[0].length : 0, m.index).trim();
    const after = text.slice(m.index + m[0].length, matches[i + 1]?.index).trim();
    const [, hours, minutes, n, u = ''] = m;
    const value = hours ? (hours.startsWith('half') ? 30 : +hours * 60 || 60) + Number(minutes ?? 0) : +n;
    const source = m[0];
    // Words beyond a comma describe a lone reading, but not one with its own words.
    const repeat = matches.slice(0, i).filter(other => other[0] === source).length;
    const holding = parts.filter(p => (' ' + p + ' ').includes(' ' + source.trim() + ' '));
    const part = holding[Math.min(repeat, holding.length - 1)] ?? text;
    const at = (' ' + part + ' ')[repeat && holding.length === 1 ? 'lastIndexOf' : 'indexOf'](' ' + source.trim() + ' ');
    const lead = part.slice(0, at);
    const within = (side: string, other: string) => bare(part) || side.length < other.length ? side : other;
    const near = within(before, lead.trim()).split(' ').slice(-6).join(' ') + ' ' +
      within(after, part.slice(at + source.trim().length).trim()).split(/\bwith\b/)[0].split(' ').slice(0, 4).join(' ');
    const owner = subject(part, lead);
    if (owner === 'other' || /^(?:ago|later|before|past|to the)\b/.test(after) || (after === 'after' && !matches[i + 1]) || /\b(?:by|late|above|past)$/.test(lead.trim())) continue;
    if ((!before || /^(actually|sorry|rather)$/.test(before)) && !after && matches.length === 1) continue;
    if (!u && !hours && (/^(?:dollars|kg|kilos?|mm|mil|percent|am|pm|seconds?)\b/.test(after) || /nitrox|eanx/.test(before))) continue;
    if (hours || u.startsWith('min') || (!u && /\b(?:bottom time|dive time|duration|run ?time|lasted)\b/.test(before))) {
      if (/\bhung\b/.test(text) || /\b(?:on (?:the )?deck|setting up|gearing up|suiting up|kitting up|packing|rinsing)\b/.test(part) || /\b(?:rested|problems|stop|safety|deco|ascent|descent|briefing|boat|deck|surface|between|lunch|presentation|looking for|beach|shore|walked|motored|slept|kit up|seasick|hang|hung)\b/.test(near) || /^in [a-z]+$/.test(after)) continue;
      const timed = /\b(?:time|duration|lasted)\b/.test(before);
      if (!timed && (owner !== 'own' || (/\bafter$/.test(before) && !/\b(?:out|up|ended|surfaced|finished|back|done)\b/.test(lead)))) continue;
      if (value > 0 && value <= 600 && (!draft.durationMinutes || /time|duration|lasted/.test(before)))
        facts.push({ field: 'durationMinutes', value, source });
      continue;
    }
    if (/^(?:deg|°|c|fahrenheit|f$)/.test(u) || (!u && /\b(?:water|temp(?:erature)?)\b/.test(before))) {
      if (/\b(?:air|outside|topside|room|drinking|cabin|heading|surface|ambient)\b/.test(near) || value > 105) continue;
      const unit = /f/.test(u) ? 'fahrenheit' : /c/.test(u) ? 'celsius' : draft.waterTemperature?.unit ?? (value > 40 ? 'fahrenheit' : 'celsius');
      if (owner !== 'own' && !/^c|celsius|fahrenheit/.test(u) && !/\b(?:water|sea|ocean|temp(?:erature)?|computer|watch|gauge|bottom|depth|felt|chilly|freezing|icy|cold|warm)\b/.test(text)) continue;
      if (draft.waterTemperature && !/water|temp/.test(before)) continue;
      facts.push({ field: 'waterTemperature', value: { value, unit }, source });
      continue;
    }
    // The nearest label wins: "when I splashed, ended the dive on 60 bar".
    const gas = [...before.split(/\band\b/).at(-1)!.matchAll(new RegExp(pressureLabel, 'g'))].at(-1)?.[1] ??
      (!matches[i + 1] || /^(?:at the|going in|coming out)\b/.test(after) ? pressureLabel.exec(after)?.[1] : undefined);
    if (/^(bar|psi)/.test(u) || (!u && gas && /pressure|with|on|from|finished|ended/.test(before))) {
      if (/\b(?:compressor|reserve|turn(?:ing|ed)?|rated|used|lost|consumed|drop)\b/.test(near)) continue;
      pressure = u ? u === 'psi' ? 'psi' : 'bar' : pressure ?? (value >= 500 ? 'psi' : /bars?/.test(text) ? 'bar' : undefined);
      if (!pressure || value > (pressure === 'psi' ? 5000 : 350)) continue;
      const start = gas ? /^(start|initial|began|entered|went in|splashed|going in|beginning|entry|from)/.test(gas) : value >= (pressure === 'psi' ? 1800 : 130);
      const field = start ? 'startPressure' : 'endPressure';
      if (gas || (owner === 'own' && !draft[field] && !facts.some(f => f.field === field))) facts.push({ field, value: { value, unit: pressure }, source });
      continue;
    }
    // A trailing label belongs to the preceding length unless a connector
    // opens the next reading. "vis was" introduces a value, "vis at" closes it.
    const trailing = /^(?:of )?(?:vis(?:ibility)?|viz|average|deep|max)(?: at| and|$)/;
    const left = prev && trailing.test(before) ? '' : before;
    const right = matches[i + 1] && !trailing.test(after) ? '' : after;
    if (/^at (?:depth|the bottom)\b/.test(after) && !u) continue;
    const label = lengthLabel.exec(left)?.[1] ?? lengthLabel.exec(right)?.[1];
    if (!label && owner !== 'own') continue;
    if (!u && (!label || (!length && !/max|deepest|vis|viz|average depth/.test(before)) || /^average$/.test(before))) continue;
    if (!summary && ((!before && !after) || (!u && !length))) continue;
    // "34 meters on the wreck" is the diver. "The wreck lies at 34 meters" is not.
    if (/\b(?:wreck|reef|wall|cave|ledge|mast|pinnacle|sand|tunnel|deck|line)\b/.test(within(before, lead.trim()).split(' ').slice(-6).join(' ')) && !/\b(?:we|i)\b/.test(lead)) continue;
    if (/\b(?:road|airport|pool|anchor|rope|mooring|buoy|bottom is|boat|above|limit|distance|horizontal\w*|away|long|wide|tall|high|length|height|from shore|stop|deco|hung|safety|water was)\b/.test(near)) continue;
    length = u ? u.startsWith('m') ? 'meters' : 'feet' : length ?? 'meters';
    if (!value || value > (length === 'meters' ? 150 : 500)) continue;
    const field = label && /^(v|see)/.test(label) ? 'visibility' : label && /^(a|mean)/.test(label) ? 'averageDepth' : 'maxDepth';
    if (/^(?:meter|metre|foot)$/.test(u) && after && !/^(?:deep|of|vis|viz|average|max|and|for|at)/.test(after)) continue;
    const reading = { value, unit: length };
    const known = (facts.findLast(f => f.field === field)?.value ?? draft[field]) as typeof reading | undefined;
    // "Went to 15 meters" after "max depth was 28" is another part of the dive.
    const explicit = /\b(?:max(?:imum|ed)?|deepest)\b/.test(left + ' ' + right) || (label && field !== 'maxDepth');
    if (!known || explicit || (label && metres(reading) > metres(known))) facts.push({ field, value: reading, source });
  }
  return facts;
}
