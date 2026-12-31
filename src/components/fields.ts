import type { DiveDraft, DiveType, FieldId } from '../capture/contracts';

export const labels: Record<FieldId, string> = {
  siteName: 'Dive site',
  date: 'Date',
  startTime: 'Start time',
  location: 'Location',
  maxDepth: 'Max depth',
  durationMinutes: 'Dive time',
  oxygenPercent: 'Gas',
  waterTemperature: 'Water',
  visibility: 'Visibility',
  averageDepth: 'Avg depth',
  startPressure: 'Start pressure',
  endPressure: 'End pressure',
  weight: 'Weight',
  exposureSuit: 'Suit',
  buddies: 'Buddies',
  marineLife: 'Seen',
  notes: 'Notes',
  diveTypes: 'Dive types',
};
export const units: Partial<Record<FieldId, string[]>> = {
  maxDepth: ['meters', 'feet'],
  averageDepth: ['meters', 'feet'],
  visibility: ['meters', 'feet'],
  waterTemperature: ['celsius', 'fahrenheit'],
  startPressure: ['bar', 'psi'],
  endPressure: ['bar', 'psi'],
  weight: ['kilograms', 'pounds'],
};
export const types: DiveType[] = [
  'shore',
  'boat',
  'wreck',
  'reef',
  'drift',
  'night',
  'deep',
  'cave',
  'training',
  'other',
];
export const lists: FieldId[] = ['buddies', 'marineLife', 'diveTypes'];

export function parseInput(field: FieldId, input: string, unit?: string): DiveDraft[FieldId] {
  const text = input.trim();
  if (!text) return undefined;
  if (field === 'date') {
    const date = new Date(text + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== text)
      throw new Error('Enter a valid date as YYYY-MM-DD.');
  }
  if (field === 'startTime' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text))
    throw new Error('Enter a 24-hour time as HH:mm.');
  if (lists.includes(field)) {
    const items = text
      .split(/[,\n]/)
      .map((v) => v.trim())
      .filter(Boolean);
    if (!items.length) throw new Error('Enter an item or clear the field.');
    if (field === 'diveTypes' && items.some((item) => !types.includes(item as DiveType)))
      throw new Error('Choose a listed dive type.');
    return [...new Set(items)];
  }
  if (units[field] || field === 'durationMinutes' || field === 'oxygenPercent') {
    const value = Number(text.replace(',', '.'));
    if (!/^-?(?:\d+([.,]\d+)?|[.,]\d+)$/.test(text) || !Number.isFinite(value))
      throw new Error('Enter a number.');
    if (field !== 'waterTemperature' && value < 0) throw new Error('Enter zero or more.');
    if (field === 'oxygenPercent' && (value <= 0 || value > 100))
      throw new Error('Oxygen must be above 0% and at most 100%.');
    if (field === 'durationMinutes' && value <= 0) throw new Error('Enter a duration above zero.');
    if (!units[field]) return value;
    if (!unit || !units[field]?.includes(unit)) throw new Error('Choose a unit.');
    return { value, unit } as DiveDraft[FieldId];
  }
  return text;
}

// Reserve the width of the actual remaining count, including its leading gap.
export function visibleCount(width: number, items: number[], badges: number[], gap: number) {
  let used = 0;
  let count = 0;
  for (let i = 0; i < items.length; i++) {
    if (used + badges[items.length - i - 1] <= width) count = i;
    used += items[i];
    if (used > width) return count;
    used += gap;
  }
  return items.length;
}
