const people = 'buddy|guide|instructor|divemaster|partner|friend|sister|brother|wife|husband|mate|son|daughter|dad|mum|mom|girlfriend|boyfriend';
/** Diving with someone is still the speaker's dive. Drop the companion. */
export function company(text: string) {
  return text.replace(new RegExp('\\b(?:with|and) (?:my |our |the )?(?:' + people + ')s?\\b', 'g'), ' ')
    .replace(new RegExp('\\bmy (?:\\w+ )?(?:' + people + ') and i\\b', 'g'), 'we')
    .replace(/\b(?:big|little) brothers?\b/g, ' ').replace(/ +/g, ' ').trim();
}
