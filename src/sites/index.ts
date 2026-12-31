import { shown } from '../storage/row.ts';
import type { Dive } from '../capture/contracts';
import type { SiteContext, SiteMatcher } from './contracts';
import { createSiteMatcher, positionLookup } from './match.ts';

let shared: SiteMatcher | null | undefined;
export function getSiteMatcher() {
  if (shared === undefined) {
    try {
      shared = createSiteMatcher(require('./sites.json'));
    } catch {
      shared = null;
    }
  }
  return shared ?? undefined;
}

// Storage returns newest first.
export function pastSites(dives: Dive[]) {
  const past: SiteContext['past'] = [];
  const seen = new Set<string>();
  for (const dive of dives) {
    const fields=shown(dive);
    const siteName = fields.siteName?.trim();
    const location = fields.location?.trim();
    const key = JSON.stringify([siteName, location || '']).toLowerCase();
    if (!siteName || seen.has(key)) continue;
    seen.add(key);
    past.push({ siteName, location });
    if (past.length === 200) break;
  }
  return past;
}

let lookup: ReturnType<typeof positionLookup> | undefined;
export function sitePosition(name: string, location?: string | null) {
  lookup ??= positionLookup(require('./sites.json'));
  return lookup(name, location);
}
