import type { Dive } from '../capture/contracts';
import type { SiteContext, SiteMatcher } from './contracts';
import { createSiteMatcher } from './match.ts';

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
  for (const { fields } of dives) {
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
