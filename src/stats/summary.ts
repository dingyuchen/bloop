import type { Dive, DiveDraft } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft.ts';
import { ordered } from '../logbook/book.ts';
import { hours, inMeters, underwater } from '../logbook/totals.ts';
import { diveDay, shown } from '../storage/row.ts';

const months = 'January February March April May June July August September October November December'.split(' ');

export function periods(dives: Dive[]) {
  const all = ordered(dives);
  const years = new Map<string, Dive[]>();
  for (const dive of all) {
    const year = diveDay(dive).slice(0,4);
    if (!year) continue;
    if (!years.has(year)) years.set(year, []);
    years.get(year)!.push(dive);
  }
  return { all, years };
}

function frequent(fields: DiveDraft[], key: 'marineLife' | 'buddies') {
  const names = new Map<string, {count:number; spellings:Map<string,number>}>();
  for (const field of fields) {
    const seen = new Set<string>();
    for (const raw of field[key] ?? []) {
      const name = raw.trim();
      const id = name.toLowerCase();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const item = names.get(id) ?? {count:0, spellings:new Map<string,number>()};
      item.count++;
      item.spellings.set(name, (item.spellings.get(name) ?? 0)+1);
      names.set(id,item);
    }
  }
  return [...names.values()].sort((a,b)=>b.count-a.count).slice(0,5).map(({count,spellings})=>({
    name:[...spellings].sort((a,b)=>b[1]-a[1])[0][0], count,
  }));
}

export function summary(book: ReturnType<typeof periods>, selected?: string) {
  const year = selected && book.years.has(selected) ? selected : undefined;
  const dives = year ? book.years.get(year)! : book.all;
  const fields = dives.map(shown);
  const places = new Set(fields.map(f=>f.location?.toLowerCase().replace(/\s/g,'')).filter(Boolean)).size;
  const minutes = underwater(dives);
  const detail = [
    minutes && hours(minutes)+' underwater',
    places && places+(places===1 ? ' place' : ' places'),
  ].filter(Boolean).join(', ');

  const monthly = !!year || book.years.size===1;
  const years = [...book.years.keys()];
  const first = Number(years[0]);
  const bars = monthly ? months.map(name=>({name, minutes:0}))
    : Array.from({length:years.length ? Number(years[years.length-1])-first+1 : 0},(_,i)=>{
      const name = String(first+i).padStart(4,'0');
      return {name,minutes:underwater(book.years.get(name) ?? [])};
    });
  const days = new Map<string,{first:number; count:number; location?:string}>();
  const records: {title:string; id:string; caption:string; value:string}[] = [];
  function record(title:string, index:number, value:string) {
    const day = diveDay(dives[index]);
    const date = day ? formatField('date',day)+(year ? '' : ' '+day.slice(0,4)) : 'Unknown date';
    const f = fields[index];
    const site = (title==='Busiest day' && days.get(day)?.location) || f.siteName?.trim() || f.location?.trim() || 'Unnamed dive';
    records.push({title,id:dives[index].id,caption:site+', '+date,value});
  }

  let deepest = 0, longest = 0, coldest = Infinity;
  let depth = -1, duration = -1, temperature = -1;
  fields.forEach((f,i)=>{
    const day = diveDay(dives[i]);
    if (day) {
      const group = days.get(day) ?? {first:i,count:0};
      group.count++;
      group.location ||= f.location?.trim();
      days.set(day,group);
      if (monthly) bars[Number(day.slice(5,7))-1].minutes += Math.max(0,f.durationMinutes ?? 0);
    }
    if (f.maxDepth && inMeters(f.maxDepth)>deepest+1e-9) {
      deepest = inMeters(f.maxDepth);
      depth = i;
    }
    if (f.durationMinutes && f.durationMinutes>longest) {
      longest = f.durationMinutes;
      duration = i;
    }
    if (f.waterTemperature) {
      const {value,unit} = f.waterTemperature;
      const c = unit==='fahrenheit' ? (value-32)*5/9 : value;
      if (c<coldest-1e-9) {
        coldest = c;
        temperature = i;
      }
    }
  });
  if (depth>=0) record('Deepest',depth,formatField('maxDepth',fields[depth].maxDepth));
  if (duration>=0) record('Longest',duration,formatField('durationMinutes',longest));
  if (temperature>=0) record('Coldest',temperature,formatField('waterTemperature',fields[temperature].waterTemperature));
  let busiest = {first:0,count:1};
  for (const day of days.values()) if (day.count>busiest.count) busiest = day;
  if (busiest.count>1) record('Busiest day',busiest.first,busiest.count+' dives');

  return {
    year, count:dives.length, detail, records, monthly, bars,
    seen:frequent(fields,'marineLife'), buddies:frequent(fields,'buddies'),
  };
}

export function pickedIndex(bars:{name:string; minutes:number}[], name?:string) {
  const selected = bars.findIndex(b=>b.name===name && b.minutes>0);
  if (selected>=0) return selected;
  return bars.reduce((best,b,i)=>b.minutes>bars[best].minutes ? i : best,0);
}

export function grid(max:number) {
  const unit = max<60 ? 1 : 60;
  const target = max/unit/3;
  const scale = 10**Math.max(0,Math.floor(Math.log10(target)));
  const step = [1,2,4,5,6,8,10].find(n=>n*scale>=target)! * scale * unit;
  return max<=step*2 ? [step,step*2] : [step,step*2,step*3];
}

export function spoken(minutes:number) {
  return hours(minutes).replace(/(\d+) h/,(_,n)=>n+(n==='1'?' hour':' hours'))
    .replace(/(\d+) min/,(_,n)=>n+(n==='1'?' minute':' minutes'));
}
