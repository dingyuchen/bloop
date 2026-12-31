import type { SiteContext, SiteMatcher } from '../../sites/contracts';
import { resolveSite, type Suggestions } from '../../sites/mention.ts';
import type { DiveDraft, FieldId, FieldPatch, TranscriptPhrase } from '../contracts';
import { align, localDate, normalizeWords, units } from './align.ts';
import { applyPatch, isList } from './draft.ts';
import { correctedValue, correctionCue, extractRules } from './rules.ts';

export { applyPatch, formatField } from './draft.ts';

type Model = (text: string, today: string, previous: string, draft: DiveDraft) => Promise<DiveDraft>;
type Options = {
  today: Date | string;
  getDraft(): DiveDraft;
  onPatches(patches: FieldPatch[]): void;
  onError(error: Error): void;
  onTiming?(ms: number): void;
  matcher?: SiteMatcher | (() => SiteMatcher | undefined);
  context?: SiteContext;
  onSuggestions?(value?: Suggestions): void;
  model?: Model;
};

const nativeModel: Model = async (...args) => {
  const native = await import('../../../modules/dive-log-extractor/index.ts');
  if (native.getAvailability() !== 'available') return {};
  return native.extractPhrase(...args);
};

// Resolve repeated scalars before either live delivery or ordered replay.
function finalValues(patches: FieldPatch[]) {
  const last = new Map(patches.map(p => [p.field, p]));
  return patches.filter(p => isList(p.field) || last.get(p.field) === p);
}

function explicitNumber(phrase: TranscriptPhrase, patch: FieldPatch) {
  if (typeof patch.value === 'string') return false;
  const end = phrase.words.findIndex(w => w.id === patch.wordIds.at(-1));
  if (end >= 0 && correctionCue.test(normalizeWords(
    phrase.words.slice(end + 1, end + 4).map(w => w.text).join(' '),
  ))) return false;
  const evidence = normalizeWords(phrase.words
    .filter(word => patch.wordIds.includes(word.id))
    .map(word => word.text).join(' '));
  if (typeof patch.value === 'object')
    return new RegExp('\\d ?(?:' + units[patch.value.unit] + ')$').test(evidence);
  return /(?:hours?|min(?:ute)?s?|percent|%|nitrox|eanx?)/.test(evidence);
}

export function createExtractor({
  today,
  getDraft,
  onPatches,
  onError,
  onTiming,
  matcher: source, context: sites = { past: [] }, onSuggestions,
  model = nativeModel,
}: Options) {
  const date = localDate(today);
  const latest = new Map<FieldId, number>();
  const lastMention = new Map<string, number>();
  const seen = new Set<string>();
  let previous = '';
  let pending = Promise.resolve();
  let cancelled = false;
  let history: DiveDraft = {};
  let confidentSite: string | undefined;
  let recent: FieldPatch | undefined;
  let previousWeight = false;
  const unlocked = new Set<FieldId>();

  function push(phrase: TranscriptPhrase) {
    if (cancelled || !phrase.isFinal || seen.has(phrase.id)) return;
    seen.add(phrase.id);
    const order = seen.size;
    const prior = previous;
    previous = phrase.text;
    const before = { ...getDraft() };
    if (order === 1) history = before;
    const afterWeight = previousWeight;
    const context = { ...sites, location: before.location || sites.location };
    const matcher = typeof source === 'function' ? source() : source;
    const found = resolveSite(phrase.words.map(w => w.text), context, matcher);
    const correction = recent && correctionCue.test(normalizeWords(phrase.text))
      && /^\d+(?:\.\d+)?$/.test(normalizeWords(phrase.text).replace(correctionCue, '').trim())
      ? correctedValue(recent, phrase) : undefined;
    function rules(draft: DiveDraft) {
      if (correction) return [{ ...correction, phraseId: phrase.id }];
      const facts = finalValues(extractRules(phrase, draft, date, afterWeight, true));
      if (!matcher) return facts;
      const patches: FieldPatch[] = facts.filter(p => p.field !== 'siteName' && p.field !== 'location');
      if (!found || (!found.canReplace && (draft.siteName || draft.location))) return patches;
      for (const field of ['siteName', 'location'] as const) {
        const value = found[field];
        const span = field === 'location' ? found.locationSpan ?? found.siteSpan : found.siteSpan;
        if (value && span && !(field === 'location' && !found.locationSpan && draft.location))
          patches.push({ field, value, phraseId: phrase.id, wordIds: phrase.words.slice(...span).map(w => w.id) } as FieldPatch);
      }
      return patches;
    }
    const instant = rules(before);
    if (instant.some(p => p.field === 'siteName')) onSuggestions?.(found?.suggestions);
    recent = instant.findLast(p => typeof p.value !== 'string' && p.wordIds.at(-1) === phrase.words.at(-1)?.id);
    previousWeight = instant.some(p => p.field === 'weight');
    for (const patch of instant) {
      if (patch.field === 'buddies') lastMention.set(patch.value.toLowerCase(), order);
      latest.set(patch.field, order);
    }

    pending = pending
      .then(async () => {
        if (cancelled) return;
        // Replay against the ordered prefix. Live rules may have guessed a stale unit.
        const context = history;
        const ordered = rules(history);
        if (ordered.some(p => p.field === 'siteName'))
          confidentSite = found?.confident ? found.siteName : undefined;
        const confirmed = new Set<FieldId>();
        const corrections: FieldPatch[] = [];
        for (const patch of ordered) {
          history = applyPatch(history, patch, unlocked).draft;
          if (isList(patch.field)) continue;
          const live = instant.findLast(p => p.field === patch.field);
          if (live && !applyPatch({ [live.field]: live.value }, patch, unlocked).changed) {
            if (explicitNumber(phrase, patch)) confirmed.add(patch.field);
          } else if ((latest.get(patch.field) ?? 0) <= order) {
            corrections.push(patch);
          }
        }
        if (corrections.length) onPatches(corrections);

        const start = performance.now();
        let result: DiveDraft;
        try {
          result = await model(phrase.text, date, prior, context);
        } finally {
          if (!cancelled) onTiming?.(performance.now() - start);
        }
        if (cancelled) return;
        if (matcher && (result.siteName || result.location)) {
          const text = ['We dove', result.siteName, result.location && 'in ' + result.location].filter(Boolean).join(' ');
          const match = resolveSite(text.split(/\s+/), { ...sites, location: history.location || sites.location }, matcher);
          result = { ...result };
          if ((!found && !match?.confident) || (!found?.canReplace && (context.siteName || context.location)) ||
              (found?.siteName && !found.locationSpan)) {
            delete result.location;
            delete result.siteName;
          }
          const correction = match?.confident && match.siteName !== confidentSite &&
            (!confidentSite || /\b(?:actually|sorry|i mean|correction|make that)\b/i.test(phrase.text));
          if (!correction && (confidentSite || found?.siteSpan)) {
            if (result.siteName && confidentSite && match?.siteName !== confidentSite) delete result.location;
            delete result.siteName;
          } else if (result.siteName) {
            result.siteName = match?.siteName || result.siteName;
            confidentSite = match?.confident ? result.siteName : undefined;
            if ((latest.get('siteName') ?? 0) <= order) onSuggestions?.(match?.suggestions);
          }
          if (!correction && found?.location) delete result.location;
          else if (match?.location && (result.siteName || result.location)) result.location = match.location;
        }
        const patches: FieldPatch[] = [];
        for (const field of Object.keys(result) as FieldId[]) {
          const entry = result[field];
          if (confirmed.has(field)) continue;
          // Only retract buddy names introduced by this phrase. Later mentions
          // can depend on the same name, so leave those live entries intact.
          let replaces: string[] | undefined;
          if (field === 'buddies' && Array.isArray(result.buddies)) {
            replaces = history.buddies?.filter(name =>
              !context.buddies?.includes(name) &&
              !result.buddies?.some(modelName => name.toLowerCase() === modelName.toLowerCase()));
          }
          const removeOnly = !!replaces?.length && Array.isArray(entry) && !entry.length;
          for (const value of removeOnly ? [replaces![0]] : Array.isArray(entry) ? entry : [entry]) {
            if (value == null || (typeof value === 'string' && !value.trim())) continue;
            const patch = {
              ...(replaces?.length ? { replaces } : {}),
              ...(removeOnly ? { removeOnly } : {}),
              field,
              value,
              phraseId: phrase.id,
              wordIds: removeOnly ? [] : align(phrase, field, value, date),
            } as FieldPatch;
            const update = applyPatch(history, patch, unlocked);
            if (update.changed && field === 'buddies') {
              // Replay removes the guess now. Live delivery must preserve any
              // pending mentions until their own model results arrive.
              const liveRemovals = replaces?.filter(name => lastMention.get(name.toLowerCase()) === order);
              if (!removeOnly || liveRemovals?.length) {
                const position = update.draft.buddies?.findIndex(
                  name => name.toLowerCase() === String(value).toLowerCase(),
                );
                // Flights target the tail, so don't animate an earlier insertion.
                const wordIds = (latest.get('buddies') ?? 0) > order ? [] : patch.wordIds;
                const live = { ...patch, replaces: liveRemovals, position, wordIds };
                patches.push(live);
              }
            } else if (update.changed && (isList(field) || (latest.get(field) ?? 0) <= order)) {
              patches.push(patch);
            }
            replaces = undefined;
            history = update.draft;
          }
        }
        if (patches.length) onPatches(patches);
      })
      .catch((error) => {
        if (!cancelled) onError(error instanceof Error ? error : new Error(String(error)));
      });
    if (instant.length) onPatches(instant);
  }
  return {
    push,
    idle: () => pending,
    cancel: () => {
      cancelled = true;
    },
  };
}
