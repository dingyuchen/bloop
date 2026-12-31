import type { Dive, DiveDraft } from '../capture/contracts';
import { shown } from '../storage/row.ts';

export function inMeters(depth: NonNullable<DiveDraft['maxDepth']>) {
  return depth.value * (depth.unit === 'feet' ? 0.3048 : 1);
}

/** Minutes. Dives without a dive time add nothing. */
export function underwater(dives: Dive[]) {
  return dives.reduce((sum, d) => sum + Math.max(0, shown(d).durationMinutes ?? 0), 0);
}

/** "51 min", "6 h", "5 h 8 min". Short drops the minutes from 10 hours up. */
export function hours(minutes: number, short = false) {
  const total = Math.max(0, Math.round(minutes));
  if (short && total >= 600) return Math.round(total / 60) + ' h';
  const h = Math.floor(total / 60), m = total % 60;
  return [h && h + ' h', (m || !h) && m + ' min'].filter(Boolean).join(' ');
}
