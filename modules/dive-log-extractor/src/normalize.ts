import type { DiveLogEntry, RawDiveLog } from './types';

const round1 = (n: number) => Math.round(n * 10) / 10;

const toMeters = (m?: { value: number; unit: 'meters' | 'feet' }) =>
  m && round1(m.unit === 'feet' ? m.value * 0.3048 : m.value);

const toCelsius = (t?: { value: number; unit: 'celsius' | 'fahrenheit' }) =>
  t && round1(t.unit === 'fahrenheit' ? ((t.value - 32) * 5) / 9 : t.value);

const toBar = (p?: { value: number; unit: 'bar' | 'psi' }) =>
  p && Math.round(p.unit === 'psi' ? p.value / 14.5038 : p.value);

const toKg = (w?: { value: number; unit: 'kilograms' | 'pounds' }) =>
  w && round1(w.unit === 'pounds' ? w.value * 0.453592 : w.value);

export function normalize(raw: RawDiveLog, sourceText: string): DiveLogEntry {
  return {
    date: raw.date,
    siteName: raw.siteName,
    location: raw.location,
    diveTypes: raw.diveTypes,
    maxDepthM: toMeters(raw.maxDepth),
    averageDepthM: toMeters(raw.averageDepth),
    durationMinutes: raw.durationMinutes,
    startTime: raw.startTime,
    waterTempC: toCelsius(raw.waterTemperature),
    visibilityM: toMeters(raw.visibility),
    startPressureBar: toBar(raw.startPressure),
    endPressureBar: toBar(raw.endPressure),
    oxygenPercent: raw.oxygenPercent,
    weightKg: toKg(raw.weight),
    exposureSuit: raw.exposureSuit,
    buddies: raw.buddies,
    marineLife: raw.marineLife,
    notes: raw.notes,
    sourceText,
  };
}
