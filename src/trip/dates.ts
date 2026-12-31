import { formatField } from '../capture/extraction/draft.ts';

export function date(day: string) {
  if(!day) return 'Unknown date';
  return formatField('date', day) + ' ' + day.slice(0,4);
}

export function range(start: string, end: string) {
  if (start === end) return date(start);
  const first = start.slice(0,7) === end.slice(0,7) ? Number(start.slice(-2))
    : start.slice(0,4) === end.slice(0,4) ? formatField('date', start) : date(start);
  return first + ' – ' + date(end);
}

