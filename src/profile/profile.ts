import type { Profile, Series, Cylinder } from '../../modules/dive-computer/src/types.ts';

export function indexAt(times:number[], time:number) {
  let lo=0, hi=times.length;
  while (lo<hi) {
    const mid=(lo+hi)>>>1;
    if (times[mid]<=time) lo=mid+1;
    else hi=mid;
  }
  return lo-1;
}

export function axisEnd({times,values}:Series) {
  const last=times.at(-1) || 1;
  for (let i=values.length-1;i>=0;i--)
    if (values[i]>50) return Math.min(last,times[i]+15000);
  return last;
}

export type Point={time:number; value:number};
export function reduce({times,values}:Series,end:number,width:number) {
  const points:Point[]=[];
  function add(i:number) {
    if (points.at(-1)?.time!==times[i]) points.push({time:times[i],value:values[i]});
  }
  const last=indexAt(times,end);
  if (last<0) return points;
  add(0);
  const span=end/Math.max(1,Math.floor(width/2));
  for (let i=0;i<=last;) {
    const edge=(Math.floor(times[i]/span)+1)*span;
    let min=i,max=i;
    for (i++;i<=last && times[i]<edge;i++) {
      if (values[i]<values[min]) min=i;
      if (values[i]>values[max]) max=i;
    }
    add(Math.min(min,max));
    add(Math.max(min,max));
  }
  add(last);
  return points;
}

export function shape(depth:Series,width:number) {
  const end=axisEnd(depth);
  const points=reduce(depth,end,width);
  const peak=points.reduce((a,b)=>a.value>=b.value?a:b);
  return {points,end,peak};
}

export function reader({times,values,hold}:Series & {hold?:boolean}) {
  const gaps=hold?[]:times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
  const limit=hold?Infinity:Math.max(15000,4*(gaps[Math.floor((gaps.length-1)/2)] ?? 15000));
  return (time:number)=>{
    const i=indexAt(times,time);
    return i<0 || time-times[i]>limit ? undefined : values[i];
  };
}

export function grid(cm:number,feet:boolean) {
  const unit=feet?30.48:100;
  const max=Math.max(1,cm/unit);
  const steps=feet?[20,50,100]:[5,10,20];
  const step=steps.find(n=>max<=4*n) ?? steps[2];
  return Array.from({length:Math.floor(max/step)},(_,i)=>(i+1)*step);
}

export function noStop(seconds:number|undefined,ceiling:number|undefined,feet:boolean) {
  if (ceiling && ceiling>0) return 'Deco '+ +(ceiling/(feet?30.48:100)).toFixed(1)+(feet?' ft':' m');
  return seconds==null?'—':Math.floor(seconds/60)+' min';
}

// Native logs alternate between NDL and ceiling samples without writing a zero on exit.
export function ceilingSeries({ceiling,ndl}:Profile) {
  if (!ceiling) return;
  if (!ndl) return {...ceiling,hold:true};
  const times:number[]=[], values:number[]=[];
  let i=0;
  for (const [j,t] of ndl.times.entries()) {
    if (ndl.values[j]<=0) continue;
    while (i<ceiling.times.length && ceiling.times[i]<t) {
      times.push(ceiling.times[i]);
      values.push(ceiling.values[i++]);
    }
    if (values.at(-1) && ceiling.times[i]!==t) {
      times.push(t);
      values.push(0);
    }
  }
  for (;i<ceiling.times.length;i++) {
    times.push(ceiling.times[i]);
    values.push(ceiling.values[i]);
  }
  return {times,values,hold:true};
}

export function channels(profile:Profile,end:number,width:number,cylinders:Cylinder[]=[]) {
  const switches=profile.events?.filter(e=>e.type==='gas_switch' && e.gas_number!=null).sort((a,b)=>a.time-b.time) ?? [];
  const times=switches.map(e=>e.time);
  const tanks=profile.pressures?.filter(s=>s.times[0]<=end) ?? [];
  const first=cylinders.length
    ? cylinders.find(c=>tanks.some(t=>t.gas_number===c.gas_number))?.gas_number
    : Math.min(...tanks.map(t=>t.gas_number));
  function channel(name:string,series:(Series & {gas_number?:number})[],format:(value:number)=>string) {
    const lines=series.filter(s=>s.times[0]<=end).map(s=>({
      gas:s.gas_number,read:reader(s),points:reduce(s,end,width),
    }));
    const values=lines.flatMap(l=>l.points.map(p=>p.value));
    const min=values.reduce((a,b)=>Math.min(a,b),Infinity);
    const max=values.reduce((a,b)=>Math.max(a,b),-Infinity);
    function read(time:number) {
      if (name!=='Tank') return lines[0]?.read(time);
      const gas=switches[indexAt(times,time)]?.gas_number ?? first;
      return lines.find(l=>l.gas===gas)?.read(time);
    }
    return {name,lines,read,min,max,format};
  }
  const {temperature,ndl,ceiling,heart_rate:heart}=profile;
  return [
    channel('Water',temperature?[temperature]:[],v=>Math.round(v/100)+' °C'),
    channel('Tank',tanks,v=>Math.round(v/10)+' bar'),
    channel('No-stop',ndl?[ndl]:[],v=>noStop(v,0,false)),
    channel('Heart',heart?[heart]:[],String),
  ].filter(c=>c.lines.length || (c.name==='No-stop' && ceiling?.times.some((t,i)=>t<=end && ceiling.values[i]>0)));
}

export function markers(profile:Profile,cylinders:Cylinder[]=[]) {
  const labels:{time:number;label:string}[]=[];
  const warnings:{time:number;label:string}[]=[];
  const stops=profile.extensions?.bloop.stops?.filter(s=>s.kind==='safety') ?? [];
  for (const e of profile.events??[]) {
    if (e.type==='ascent_rate') warnings.push({time:e.time,label:e.label || 'Ascent rate'});
    if (e.type==='gas_switch' && e.gas_number!=null) {
      const {oxygen,helium}=cylinders.find(c=>c.gas_number===e.gas_number) ?? {};
      const label=oxygen==null?e.label || 'Gas switch':oxygen===100?'O2':helium?'Tx '+oxygen+'/'+helium:
        oxygen===21?'Air':'EAN'+oxygen;
      labels.push({time:e.time,label});
    }
    if (e.type==='bookmark') labels.push({time:e.time,label:e.label || 'Bookmark'});
    if (e.type?.startsWith('safety_stop') && !((e.extensions?.bloop.flags ?? 0) & 2) &&
        !stops.some(s=>e.time>=s.time-3000 && e.time<=s.time+s.duration*1000+3000))
      labels.push({time:e.time,label:'Safety stop'});
  }
  let safetyEnd=-1;
  for (const s of stops) {
    if (s.time>safetyEnd) labels.push({time:s.time,label:'Safety stop'});
    safetyEnd=Math.max(safetyEnd,s.time+s.duration*1000);
  }
  return {labels,warnings};
}

export function adjustment(end:number) {
  return end<600000?end/20:60000;
}

export function spokenTime(time:number) {
  const seconds=Math.floor(time/1000);
  const minutes=Math.floor(seconds/60);
  return (minutes?minutes+(minutes===1?' minute ':' minutes '):'')+
    seconds%60+(seconds%60===1?' second':' seconds');
}

type PreviewData=ReturnType<typeof shape> | null;
const cache=new WeakMap<object,Promise<PreviewData>>();

export function preview(key:object,width:number,load:()=>Promise<Series|null>) {
  let result=cache.get(key);
  if (!result) {
    result=load().then(depth=>depth?shape(depth,width):null).catch(error=>{
      cache.delete(key);
      throw error;
    });
    cache.set(key,result);
  }
  return result;
}
