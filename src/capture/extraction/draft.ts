import type { DiveDraft, DiveFields, FieldId, FieldPatch } from '../contracts';

export function isList(field: FieldId) {
  return field === 'buddies' || field === 'marineLife' || field === 'diveTypes';
}

export function applyPatch(
  draft: DiveDraft,
  { field, value, replaces, removeOnly, position }: FieldPatch & { replaces?: string[]; removeOnly?: boolean; position?: number },
  lockedFields: ReadonlySet<FieldId>,
) {
  const unchanged = { draft, changed: false };
  if (lockedFields.has(field)) return unchanged;
  const old = draft[field];
  if (isList(field)) {
    const original: string[] = Array.isArray(old) ? old : [];
    const items = replaces ? original.filter(item => !replaces.includes(item)) : original;
    const existing = items.findIndex(item => item.toLowerCase() === String(value).toLowerCase());
    if (removeOnly || (existing >= 0 && (position === undefined || existing === position)))
      return items.length === original.length ? unchanged :
        { draft: { ...draft, [field]: items }, changed: true };
    const next = [...items];
    if (existing >= 0) next.splice(existing, 1);
    next.splice(position ?? items.length, 0, String(value));
    return { draft: { ...draft, [field]: next }, changed: true };
  }
  if (
    old === value ||
    (typeof value === 'object' &&
      typeof old === 'object' &&
      'unit' in old &&
      old.unit === value.unit &&
      old.value === value.value)
  )
    return unchanged;
  return { draft: { ...draft, [field]: value }, changed: true };
}

const symbols = {
  meters: 'm',
  feet: 'ft',
  celsius: '°C',
  fahrenheit: '°F',
  kilograms: 'kg',
  pounds: 'lb',
  bar: 'bar',
  psi: 'psi',
};
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

export function formatField(field: FieldId, value: DiveFields[FieldId] | undefined): string {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return `${value.value} ${symbols[value.unit]}`;
  if (field === 'oxygenPercent') return value === 21 ? 'Air' : 'EAN' + value;
  if (field === 'durationMinutes') return value + ' min';
  if (field === 'date' && typeof value === 'string') {
    const [, month, day] = value.split('-').map(Number);
    if (months[month - 1] && day) return day + ' ' + months[month - 1];
  }
  return String(value);
}
