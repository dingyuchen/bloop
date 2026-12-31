import type { Dive } from '../capture/contracts';

import { units, types } from '../components/fields.ts';
import { localDate } from '../capture/extraction/align.ts';

type DiveTime = Pick<Dive, 'createdAt' | 'fields' | 'computer'>;

export function shown({computer,fields}: Pick<Dive,'computer'|'fields'>) {
  if (!computer) return fields;
  const result={...computer};
  for (const [key,value] of Object.entries(fields)) {
    if (value!=null) Object.assign(result,{[key]:value});
  }
  return result;
}

export function diveDay(dive: DiveTime) {
  return shown(dive).date ?? (dive.createdAt ? localDate(new Date(dive.createdAt)) : '');
}

export function sortKey(dive: DiveTime) {
  return diveDay(dive) + 'T' + (shown(dive).startTime ?? '00:00');
}

function timestamp(value:unknown) {
  return typeof value==='string' && Number.isFinite(Date.parse(value)) ? value : '';
}

export function decodeDive(data: string, storedCreated?:string): Dive | null {
  try {
    const dive = JSON.parse(data);
    if (!dive?.id || typeof dive.id !== 'string') return null;
    dive.createdAt = timestamp(dive.createdAt) || timestamp(storedCreated);
    dive.updatedAt = timestamp(dive.updatedAt) || dive.createdAt;
    if (typeof dive.transcript !== 'string') dive.transcript='';
    const fields = dive.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {...dive,fields:{}};
    for (const [key,value] of Object.entries(fields)) {
      if (['marineLife','buddies','diveTypes'].includes(key)) {
        if (Array.isArray(value)) {
          const valid=value.filter(v=>typeof v==='string' && (key!=='diveTypes' || types.some(type=>type===v)));
          if (valid.length || !value.length) {
            fields[key]=valid;
            continue;
          }
        }
      } else if (['durationMinutes','oxygenPercent'].includes(key)) {
        if (Number.isFinite(value)) continue;
      } else if (key==='date') {
        if (typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          timestamp(value) && new Date(value).toISOString().slice(0,10)===value) continue;
      } else if (key==='startTime') {
        if (typeof value==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) continue;
      } else if (['siteName','location','notes','exposureSuit'].includes(key)) {
        if (typeof value==='string') continue;
      } else if (Object.hasOwn(units,key) && value && typeof value==='object' &&
        'value' in value && Number.isFinite(value.value) && 'unit' in value &&
        typeof value.unit==='string' && units[key as keyof typeof units]?.includes(value.unit)) continue;
      delete fields[key];
    }
    return dive;
  } catch {
    return null;
  }
}
