import native from './src/DiveLogExtractorModule';
import type { Availability, RawDiveLog } from './src/types';

export type { Availability, RawDiveLog } from './src/types';

export function getAvailability(): Availability {
  return native.getAvailability();
}

export async function prewarm() {
  if (getAvailability() === 'available') await native.prewarm();
}

export function extractPhrase(
  text: string,
  today: string,
  previous: string,
  draft: Partial<RawDiveLog>,
) {
  return native.extractAsync(text, today, previous.slice(-500), JSON.stringify(draft).slice(0, 1400));
}
