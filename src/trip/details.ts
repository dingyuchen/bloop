import type { Dive } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft.ts';
import { hours, inMeters, underwater } from '../logbook/totals.ts';
import type { Site } from '../map/layout.ts';
import { diveDay, shown } from '../storage/row.ts';
import { range } from './dates.ts';

const weekday=new Intl.DateTimeFormat('en',{weekday:'long',timeZone:'UTC'});

type Position=Pick<Site,'latitude'|'longitude'>;

function meters(a:Position,b:Position) {
  const k=Math.cos((a.latitude+b.latitude)*Math.PI/360);
  const dx=Math.abs(a.longitude-b.longitude);
  return 111200*Math.hypot(a.latitude-b.latitude,k*Math.min(dx,360-dx));
}

export function details(dives:Dive[], position:(name:string,place?:string|null)=>Position & {id:string}|undefined,
  positions?:ReadonlyMap<string,Position>) {
  const fixes:Site[]=[];
  const located=new Set<string>();
  const sites=new Map<string,Site>();
  const seen=new Map<string,string>();
  let deepest:Dive['fields']['maxDepth'], previous='', feet=0, depths=0;
  const rows=dives.map(d=>{
    const day=diveDay(d);
    const heading=day && day!==previous ? weekday.format(new Date(day))+' '+formatField('date',day) : '';
    previous=day;
    const f=shown(d);
    const name=f.siteName?.trim() || 'Unnamed dive';
    const listed=f.siteName ? position(name,f.location) : undefined;
    const entry=positions?.get(d.id);
    const gps=entry && (entry.latitude || entry.longitude) ? entry : undefined;
    let site:Site|undefined;
    if(listed && (!gps || meters(listed,gps)<=1000)){
      site=sites.get(listed.id) ?? {...listed,name,count:0};
      if(gps && !located.has(listed.id)){
        Object.assign(site,gps);
        located.add(listed.id);
      }
    } else if(gps){
      site=fixes.find(s=>s.name.toLowerCase()===name.toLowerCase() && meters(s,gps)<=200);
      if(!site){
        site={...gps,id:'gps:'+d.id,name,count:0};
        fixes.push(site);
      }
    }
    if(site){
      site.count++;
      sites.set(site.id,site);
    }
    if(f.maxDepth && f.maxDepth.value>0){
      depths++;
      if(f.maxDepth.unit==='feet') feet++;
      if(!deepest || inMeters(f.maxDepth)>inMeters(deepest)) deepest=f.maxDepth;
    }
    for(const item of f.marineLife ?? []){
      const key=item.trim().toLowerCase();
      if(key && !seen.has(key)) seen.set(key,item.trim());
    }
    return {id:d.id,heading,name,site,depth:formatField('maxDepth',f.maxDepth),
      time:formatField('durationMinutes',f.durationMinutes)};
  });
  const minutes=underwater(dives);
  const days=dives.map(diveDay).filter(Boolean);
  return {rows,sites:[...sites.values()],feet:feet>depths/2,seen:[...seen.values()].join(', '),
    title:dives.length && shown(dives[dives.length-1]).location?.trim() || 'Unknown place',
    dates:days.length ? range(days[0],days[days.length-1]) : '',
    metrics:[['Dives',String(dives.length)],['Underwater',minutes?hours(minutes,true):''],
      ['Deepest',formatField('maxDepth',deepest)]].filter(([,value])=>value)};
}
