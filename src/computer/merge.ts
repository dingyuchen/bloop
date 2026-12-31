import type { ComputerDive } from '../../modules/dive-computer';
import type { Dive, DiveDraft } from '../capture/contracts';
import { diveDay, shown } from '../storage/row.ts';

const tenth = (n:number) => Math.round(n*10)/10;

export function reading(key:string,d:ComputerDive) {
  return {key,date:d.started_at.slice(0,10),startTime:d.started_at.slice(11,16),
    durationSeconds:d.submerged_time,maxDepth:d.max_depth};
}

export function toFields(d:ComputerDive):DiveDraft {
  const {date,startTime}=reading('',d);
  const fields:DiveDraft={date,startTime};
  if (d.submerged_time!=null) fields.durationMinutes=Math.max(1,Math.round(d.submerged_time/60));
  if (d.max_depth!=null) fields.maxDepth={value:tenth(d.max_depth),unit:'meters'};
  if (d.avg_depth!=null) fields.averageDepth={value:tenth(d.avg_depth),unit:'meters'};
  const temp=d.recordings[0].extensions?.bloop.temperature_minimum;
  if (temp!=null) fields.waterTemperature={value:tenth(temp),unit:'celsius'};
  if (d.cylinders?.length===1) {
    const {start_pressure,end_pressure,oxygen:o,helium}=d.cylinders[0];
    if (start_pressure!=null) fields.startPressure={value:Math.round(start_pressure),unit:'bar'};
    if (end_pressure!=null) fields.endPressure={value:Math.round(end_pressure),unit:'bar'};
    if (o!=null && !helium) fields.oxygenPercent=Math.abs(o-Math.round(o))<=0.150000001 ? Math.round(o) : tenth(o);
  }
  return fields;
}

type Reading=ReturnType<typeof reading>;

function minutes(time:string) {
  const [h,m]=time.split(':').map(Number);
  return h*60+m;
}

function compatible(d:Reading, f:DiveDraft, only:boolean) {
  if (f.maxDepth && d.maxDepth!=null) {
    const meters=f.maxDepth.value*(f.maxDepth.unit==='feet'?0.3048:1);
    if (Math.abs(meters-d.maxDepth)>3) return false;
  }
  if (d.durationSeconds!=null && f.durationMinutes!=null && Math.abs(f.durationMinutes-d.durationSeconds/60)>10) return false;
  return f.startTime ? Math.abs(minutes(f.startTime)-minutes(d.startTime))<=30 : only;
}

export function matchDives(imported:Reading[], existing:Dive[], linked=new Set<string>()) {
  const days=new Map<string,Dive[]>();
  for (const dive of existing) {
    const day=diveDay(dive);
    if (!days.has(day)) days.set(day,[]);
    days.get(day)!.push(dive);
  }
  const counts=new Map<string,number>();
  for (const d of imported) counts.set(d.date,(counts.get(d.date)??0)+1);
  // Require an unambiguous match in both directions.
  const matches=new Map<string,Dive>();
  const claimed=new Map<string,string>();
  for (const d of imported) {
    const day=days.get(d.date)??[];
    const candidates=day.filter(e=>!linked.has(e.id) &&
      compatible(d,shown(e),day.length===1 && counts.get(d.date)===1));
    for (const e of candidates) {
      if (claimed.has(e.id)) matches.delete(claimed.get(e.id)!);
      else if (candidates.length===1) matches.set(d.key,e);
      claimed.set(e.id,d.key);
    }
  }
  return matches;
}
