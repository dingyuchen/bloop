/**
 * Shared contracts for the offline dive-site list. Owned by the coordinator:
 * request changes instead of editing this file.
 */

/** One entry of the bundled list. Names are for display, in their usual spelling. */
export type DiveSite = {
  /** Stable across rebuilds, e.g. `osm:node/123` or `wd:Q123` */
  id: string;
  name: string;
  /** Other names and spellings, including local-language ones */
  aliases: string[];
  /** English country or territory name a diver would say: "Bonaire", "Egypt" */
  country: string;
  /** What a diver would call the place: island, town or region. Null when unknown. */
  area: string | null;
  /** Other place names a diver may say for this location, excluding area and country */
  places: string[];
  latitude: number | null;
  longitude: number | null;
};

export type SiteContext = {
  /** Location already in the draft or on the dive being edited */
  location?: string;
  /** The user's own logged sites, most recent first. May include names not in the list. */
  past: { siteName: string; location?: string }[];
};

export type SiteCandidate = {
  siteName: string;
  /** Text for the location field, e.g. "Cozumel, Mexico". Null when the name is ambiguous. */
  location: string | null;
  /** 0 to 1, calibrated: 0.9 means about nine in ten such matches are right */
  confidence: number;
  /** Null for a site known only from the user's own log */
  siteId: string | null;
};

/**
 * What a sentence says about where the dive was. Spans are [start, end) indexes
 * into the words passed in. Site and place are judged separately: either may be
 * known without the other.
 */
export type SiteMention = {
  /** Words naming the site. Null when only a place was said ("we dove a wreck in Thailand"). */
  siteSpan: [number, number] | null;
  /** Best first, at most 5. Empty when nothing in the list sounds close enough. */
  candidates: SiteCandidate[];
  /**
   * True when candidates[0].siteName is safe to write into the log. When false,
   * keep what was said and offer the candidates as suggestions.
   */
  confident: boolean;
  /** Words naming the place, if any */
  locationSpan: [number, number] | null;
  /** Correct spelling of the place said ("Kazumal" gives "Cozumel, Mexico"). Null when unsure. */
  location: string | null;
};

export type SiteMatcher = {
  /** Finds where a diver says they dived. Null when the sentence names neither a site nor a place. */
  find(words: string[], context: SiteContext): SiteMention | null;
  /** Ranks sites for a name typed or spoken on its own, e.g. in the site field. */
  search(text: string, context: SiteContext, limit?: number): SiteCandidate[];
};
