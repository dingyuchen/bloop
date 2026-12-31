import type { SiteCandidate, SiteContext, SiteMatcher } from './contracts';

export type Suggestions = { candidates: SiteCandidate[]; location?: string };
export const pendingSites = new Map<string, Suggestions>();

type Resolved = {
  canReplace: boolean; siteName?: string; location?: string; place?: string; suggestions?: Suggestions;
  siteSpan: [number, number] | null; locationSpan: [number, number] | null; confident: boolean;
};

// Words that show the text after a comma is a new clause, not a place.
const clause = /\d|\b(?:was|were|is|are|had|have|has|we|i|it|my|our|but|then|water|current|vis|viz|visibility|temp|temperature|max|depth|down|deep|hit|went|got|saw|stayed|dropped|came|reached|surfaced|started|(?:great|good|bad|nice|lovely|beautiful|super|easy) (?:dives?|day|fun|one|conditions)|amazing|incredible|strong|really|very|no|not|meters?|metres?|feet|minutes?|bar|degrees)\b/i;

export function resolveSite(words: string[], context: SiteContext, matcher?: SiteMatcher): Resolved | undefined {
  const mention = matcher?.find(words, context);
  if (!mention) return;
  const { confident, candidates } = mention;
  let { siteSpan, locationSpan } = mention;
  if (siteSpan && locationSpan && !mention.location && clause.test(words.slice(...locationSpan).join(' ')))
    return resolveSite(words.slice(0, siteSpan[1]), context, matcher);
  if (siteSpan && !confident) {
    const comma = words.findIndex((word, i) => i >= siteSpan![0] && i < siteSpan![1] - 1 && word.endsWith(','));
    if (comma >= 0 && clause.test(words.slice(comma + 1).join(' ')))
      return resolveSite(words.slice(0, comma + 1), context, matcher);
  }
  // An unknown place counts only when the diver set it apart: "X in Y" or "X, Y".
  if (siteSpan && locationSpan && !mention.location) {
    const [start, end] = siteSpan;
    const joined = locationSpan[0] === end && !words[end - 1].endsWith(',');
    if (joined && !confident) siteSpan = [start, locationSpan[1]];
    if (joined || /^(?:and|an)$/i.test(words[end])) locationSpan = null;
  }
  function spoken(span: [number, number]) {
    return words.slice(...span).join(' ').replace(/^[.,!?;:]+|[.,!?;:]+$/g, '')
      .replace(/[\p{L}'’]+/gu, word => word[0].toUpperCase() + word.slice(1));
  }
  const siteName = siteSpan ? confident ? candidates[0].siteName : spoken(siteSpan) : undefined;
  const location = locationSpan ? mention.location || spoken(locationSpan)
    : confident && !context.location ? candidates[0].location ?? undefined : undefined;
  const others = candidates.filter(c => c.siteName.toLowerCase() !== siteName?.toLowerCase());
  const suggestions = siteName && !confident && others.length
    ? { candidates: others.slice(0, 3), location } : undefined;
  const place = confident ? candidates[0].location ?? undefined : undefined;
  const prefix = words.slice(0, siteSpan?.[0] ?? locationSpan?.[0]).join(' ');
  const diveCue = /\b(dove|dived|diving|dives?|jumped in|site was|but today was)\b/i.test(prefix);
  const canReplace = diveCue || (confident && !!candidates[0].siteId);
  return { canReplace, siteName, location, place, suggestions, siteSpan, locationSpan, confident };
}
