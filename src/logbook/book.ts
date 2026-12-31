import type { Dive } from '../capture/contracts';
import { diveDay, shown, sortKey } from '../storage/row.ts';

import type { Suggestions } from '../sites/mention';

function compare(a:string,b:string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function ordered(dives: Dive[]) {
  return dives.map(d=>({d,key:sortKey(d)}))
    .sort((a,b)=>compare(a.key,b.key) || compare(a.d.createdAt,b.d.createdAt) || compare(a.d.id,b.d.id))
    .map(({d})=>d);
}

export function saveTokens() {
  let latest = 0;
  return () => {
    const token = ++latest;
    return () => token === latest;
  };
}

export type Edit = { id:string; fields:Dive['fields']; suggestions?:Suggestions };

export function applyEdit(dive:Dive, edit:Edit, pending:Map<string,Suggestions>) {
  const {id,fields,suggestions}=edit;
  const previous=pending.get(id);
  const undo:Edit={id,fields:Object.fromEntries(
    (Object.keys(fields) as (keyof Dive['fields'])[]).map(k=>[k,dive.fields[k]])
  )};
  if ('siteName' in fields || 'location' in fields) {
    undo.suggestions=previous;
    if (suggestions) pending.set(id,suggestions);
    else pending.delete(id);
  }
  return {next:change(dive,fields),undo};
}

export function trips(dives: Dive[]) {
  const groups: Dive[][] = [];
  for (const dive of [...dives].reverse()) {
    const last = groups.at(-1)?.at(-1);
    const location=shown(dive).location?.trim();
    if (!last || !location ||
      shown(last).location?.trim().toLowerCase() !== location.toLowerCase() ||
      Boolean(diveDay(last)) !== Boolean(diveDay(dive)) ||
      Date.parse(diveDay(last)) - Date.parse(diveDay(dive)) > 4 * 86400000)
      groups.push([]);
    groups[groups.length-1].push(dive);
  }
  return groups;
}

export function queue() {
  let tail = Promise.resolve();
  return (write: () => Promise<void>) => {
    const next = tail.then(write);
    tail = next.catch(() => {});
    return next;
  };
}

export function change(dive: Dive, fields: Dive['fields']) {
  return { ...dive, fields: {...dive.fields, ...fields}, updatedAt: new Date().toISOString() };
}

export function tripFor(dives: Dive[], id: string) {
  return trips(ordered(dives)).find(group => group.some(d => d.id === id))?.reverse() ?? [];
}
