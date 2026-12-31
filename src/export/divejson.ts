import type { ComputerDive, Cylinder, DiveSource, Recording } from '../../modules/dive-computer';
import type { Dive, Measurement } from '../capture/contracts';
import { localDate } from '../capture/extraction/align.ts';
import { shown } from '../storage/row.ts';

type Input = {key:string; source:DiveSource; dive:ComputerDive};

// UUIDv5, URL namespace. Only used for stable record identities.
function uuid(name:string) {
  const prefix=[0x6b,0xa7,0xb8,0x11,0x9d,0xad,0x11,0xd1,0x80,0xb4,0,0xc0,0x4f,0xd4,0x30,0xc8];
  const bytes=new TextEncoder().encode('bloop:'+name);
  const length=prefix.length+bytes.length;
  const data=new Uint8Array(Math.ceil((length+9)/64)*64);
  data.set(prefix);
  data.set(bytes,16);
  data[length]=128;
  const view=new DataView(data.buffer);
  view.setUint32(data.length-4,length*8);
  const h=[0x67452301,0xefcdab89,0x98badcfe,0x10325476,0xc3d2e1f0];
  const k=[0x5a827999,0x6ed9eba1,0x8f1bbcdc,0xca62c1d6];
  const rotate=(n:number,s:number)=>(n<<s)|(n>>>(32-s));
  const w=new Int32Array(80);
  for(let offset=0;offset<data.length;offset+=64){
    let [a,b,c,d,e]=h;
    for(let i=0;i<80;i++){
      w[i]=i<16 ? view.getInt32(offset+i*4) : rotate(w[i-3]^w[i-8]^w[i-14]^w[i-16],1);
      const f=i<20 ? (b&c)|(~b&d) : i>=40 && i<60 ? (b&c)|(b&d)|(c&d) : b^c^d;
      const next=(rotate(a,5)+f+e+k[Math.floor(i/20)]+w[i])|0;
      e=d; d=c; c=rotate(b,30); b=a; a=next;
    }
    [a,b,c,d,e].forEach((v,i)=>h[i]=(h[i]+v)>>>0);
  }
  h[1]=(h[1]&0xffff0fff | 0x5000)>>>0;
  h[2]=(h[2]&0x3fffffff | 0x80000000)>>>0;
  return h.slice(0,4).map(n=>n.toString(16).padStart(8,'0')).join('')
    .replace(/^(.{8})(....)(....)(....)/,'$1-$2-$3-$4-');
}

export function collections(){
  return {
    sites:new Map<string,{uuid:string;name:string;location?:{name:string}}>(),
    people:new Map<string,{uuid:string;name:string}>(),
    species:new Map<string,{uuid:string;common_name:string}>(),
  };
}
export type Collections=ReturnType<typeof collections>;

function metric(m?:Measurement<string>){
  if(!m) return;
  switch(m.unit){
    case 'feet': return m.value*0.3048;
    case 'psi': return m.value*0.06894757293168;
    case 'fahrenheit': return (m.value-32)*5/9;
    case 'pounds': return m.value*0.45359237;
    default: return m.value;
  }
}

export function mapDive(row:Dive, inputs:Input[], book:Collections){
  const f=shown(row);
  const first=inputs[0]?.dive;
  const entered:Record<string,unknown>={};
  for(const [key,v] of Object.entries(f)){
    if(typeof v==='object' && 'unit' in v && ['feet','psi','fahrenheit','pounds'].includes(v.unit)) entered[key]=v;
  }
  // Keep out-of-range entries in the extension instead of changing their values.
  function checked(key:keyof typeof f,value:number|undefined,min:number,max=Infinity){
    if(value==null || (value>=min && value<=max)) return value;
    entered[key]=f[key];
  }
  function validName(name:string){
    return name.trim().length>0 && [...name].length<=255;
  }
  const max_depth=checked('maxDepth',metric(f.maxDepth),Number.MIN_VALUE) ?? first?.max_depth;
  let avg_depth=checked('averageDepth',metric(f.averageDepth),Number.MIN_VALUE) ?? first?.avg_depth;
  let maximum=max_depth;
  if(max_depth!=null && avg_depth!=null && avg_depth>max_depth){
    if(f.averageDepth && !f.maxDepth) maximum=undefined;
    else {
      if(f.averageDepth) entered.averageDepth=f.averageDepth;
      avg_depth=undefined;
    }
  }
  const start=first?.started_at;
  const created_at=Number.isFinite(Date.parse(row.createdAt)) ? row.createdAt : undefined;
  const date=f.date || start?.slice(0,10) || (created_at && localDate(new Date(created_at)));
  if(!date) return;
  // Shown times stop at the minute. The recording also has seconds and an offset.
  const recorded=start && (!f.startTime || f.startTime===start.slice(11,16));
  const started_at=date+(recorded ? start.slice(10) : f.startTime ? 'T'+f.startTime+':00' : '');
  const cylinders:Cylinder[]=[];
  const recordings:Recording[]=[];
  for(const {dive} of inputs){
    const numbers=new Map<number,number>();
    for(const c of dive.cylinders ?? []){
      const copy={...c};
      if(inputs.length>1 && c.gas_number!=null){
        copy.gas_number=cylinders.length;
        numbers.set(c.gas_number,copy.gas_number);
      }
      cylinders.push(copy);
    }
    const rec:Recording & {started_at?:string}={...dive.recordings[0]};
    if(dive.started_at!==started_at && dive.started_at.includes('T')) rec.started_at=dive.started_at;
    const p=rec.profile;
    if(p && numbers.size){
      const remap=<T extends {gas_number?:number}>(item:T)=>item.gas_number==null ? item :
        {...item,gas_number:numbers.get(item.gas_number) ?? item.gas_number};
      rec.profile={...p,pressures:p.pressures?.map(remap),events:p.events?.map(remap)};
    }
    recordings.push(rec);
  }
  const oxygen=checked('oxygenPercent',f.oxygenPercent,0,100);
  const startPressure=checked('startPressure',metric(f.startPressure),Number.MIN_VALUE,350);
  const endPressure=checked('endPressure',metric(f.endPressure),0,350);
  if(oxygen!=null || startPressure!=null || endPressure!=null){
    const c=cylinders[0] ??= {};
    if(oxygen!=null) c.oxygen=oxygen;
    if(c.oxygen!=null && c.helium!=null && c.oxygen+c.helium>100) delete c.helium;
    if(startPressure!=null) c.start_pressure=startPressure;
    if(endPressure!=null) c.end_pressure=endPressure;
    if(c.start_pressure!=null && c.end_pressure!=null && c.end_pressure>c.start_pressure){
      if(endPressure!=null && startPressure==null) delete c.start_pressure;
      else {
        if(f.endPressure) entered.endPressure=f.endPressure;
        delete c.end_pressure;
      }
    }
  }

  const site_uuids:string[]=[];
  for(const key of ['siteName','location','marineLife','buddies'] as const){
    const v=f[key];
    if(v && !(Array.isArray(v) ? v : [v]).every(validName)) entered[key]=v;
  }
  const location=entered.location ? undefined : f.location;
  const name=(entered.siteName ? undefined : f.siteName) || location;
  if(name){
    const id=uuid('site:'+JSON.stringify([name,location]));
    book.sites.set(id,{uuid:id,name,location:location ? {name:location} : undefined});
    site_uuids.push(id);
  }
  const people=[...new Set(f.buddies)].filter(validName).map(name=>{
    const id=uuid('person:'+name);
    book.people.set(id,{uuid:id,name});
    return {person_uuid:id,role:'buddy'};
  });
  const sightings=[...new Set(f.marineLife)].filter(validName).map(common_name=>{
    const id=uuid('species:'+common_name);
    book.species.set(id,{uuid:id,common_name});
    return {species_uuid:id};
  });
  const sources=inputs.map(({key,source,dive})=>{
    const {recordings:_,...summary}=dive;
    return {key,source,summary};
  });
  return {
    uuid:/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(row.id) ? row.id.toLowerCase() : uuid('dive:'+row.id),
    started_at, created_at,
    max_depth:maximum,avg_depth,
    submerged_time:checked('durationMinutes',f.durationMinutes==null ? undefined : Math.round(f.durationMinutes*60),1) ?? first?.submerged_time,
    entry_position:first?.entry_position,exit_position:first?.exit_position,
    bottom_temperature:metric(f.waterTemperature) ?? recordings[0]?.extensions?.bloop.temperature_minimum,
    visibility:checked('visibility',metric(f.visibility),0),weight:checked('weight',metric(f.weight),0),
    tags:f.diveTypes && [...new Set(f.diveTypes)],entry_type:f.diveTypes?.find(t=>t==='shore'||t==='boat'),notes:f.notes,
    site_uuids, people, sightings, cylinders, recordings,
    extensions:{bloop:{entered,exposureSuit:f.exposureSuit,transcript:row.transcript,updatedAt:row.updatedAt,sources}},
  };
}
export type MappedDive=NonNullable<ReturnType<typeof mapDive>>;

export function divejson(book:Collections,now:string){
  const header={format:'divejson',version:'1.0',exported_at:now,generator:{name:'bloop'}};
  return {
    start:JSON.stringify(header).slice(0,-1)+',"dives":[',
    dive:(d:MappedDive,i:number)=>(i ? ',' : '')+JSON.stringify(d),
    end:()=>'],"sites":'+JSON.stringify([...book.sites.values()])+',"people":'+JSON.stringify([...book.people.values()])+
      ',"species":'+JSON.stringify([...book.species.values()])+'}',
  };
}
