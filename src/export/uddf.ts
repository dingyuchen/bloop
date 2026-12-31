import type { Recording, Series } from '../../modules/dive-computer';
import type { Collections, MappedDive } from './divejson.ts';

function escape(value:string){
  return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
const tag=(name:string,value?:number|string)=>value==null ? '' : '<'+name+'>'+escape(String(value))+'</'+name+'>';
const wrap=(name:string,xml:string)=>xml ? '<'+name+'>'+xml+'</'+name+'>' : '';
const link=(id:string)=>'<link ref="'+id+'"/>';
const pascal=(bar?:number)=>bar==null ? undefined : bar*100000;
const modes={open_circuit:'opencircuit',closed_circuit:'closedcircuit',semi_closed:'semiclosedcircuit',freedive:'apnoe',gauge:''};

function samples(rec:Recording|undefined,mixes:Map<number,string>){
  const p=rec?.profile;
  if(!p?.depth?.times.length) return '';
  const {times,values}=p.depth;
  // Assign to the closest depth, within half a typical sample interval.
  const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
  const limit=(gaps[Math.floor(gaps.length/2)] ?? 0)/2;
  function nearest(t:number,tolerance=limit){
    let lo=0,hi=times.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(times[mid]<t) lo=mid+1;
      else hi=mid;
    }
    if(lo && t-times[lo-1]<=times[lo]-t) lo--;
    return Math.abs(t-times[lo])<=tolerance ? lo : -1;
  }
  function channel(s?:Series){
    const samples=new Map<number,number>();
    s?.times.forEach((t,j)=>{
      const i=nearest(t),old=samples.get(i);
      if(i>=0 && (old==null || Math.abs(t-times[i])<Math.abs(s.times[old]-times[i]))) samples.set(i,j);
    });
    return (i:number,scale=1,offset=0)=>{
      const j=samples.get(i);
      return j==null ? undefined : (s!.values[j]+offset)/scale;
    };
  }
  const extra=p.extensions?.bloop;
  const temp=channel(p.temperature),pulse=channel(p.heart_rate),ndl=channel(p.ndl);
  const cns=channel(p.cns),po2=channel(p.ppo2),bearing=channel(extra?.bearing),rbt=channel(extra?.rbt);
  const pressures=p.pressures?.map(s=>({id:mixes.get(s.gas_number),at:channel(s)})) ?? [];
  const events=new Map<number,NonNullable<typeof p.events>>();
  for(const e of p.events ?? []){
    const i=nearest(e.time,e.type==='gas_switch' ? Infinity : limit);
    const list=events.get(i) ?? [];
    list.push(e);
    events.set(i,list);
  }
  const stops=new Map(extra?.stops?.map(s=>[nearest(s.time),s]));
  const mode=rec?.mode && modes[rec.mode];
  let xml='';
  for(const [i,time] of times.entries()){
    let alarms='',marker='',gas='';
    for(const e of events.get(i) ?? []){
      if(e.type==='ascent_rate') alarms+=tag('alarm','ascent');
      else if(e.type==='ceiling_violation'||e.type==='safety_stop_mandatory') alarms+=tag('alarm','deco');
      else if(e.type==='gas_switch' && e.gas_number!=null) gas=mixes.get(e.gas_number) ?? '';
      else marker ||= e.type==='bookmark'||e.type==='deep_stop'||e.type==='safety_stop' ? e.type : e.label ?? '';
    }
    const stop=stops.get(i);
    xml+='<waypoint>'+alarms+tag('cns',cns(i,10));
    if(stop && stop.kind!=='deep') xml+='<decostop kind="'+(stop.kind==='deco'?'mandatory':'safety')+
      '" decodepth="'+stop.depth/100+'" duration="'+stop.duration+'"/>';
    if(stop?.kind==='deep') marker||='deep_stop';
    xml+=tag('calculatedpo2',po2(i,100))+tag('depth',values[i]/100)+tag('divetime',time/1000)+
      tag('heading',bearing(i))+tag('pulserate',pulse(i,60))+tag('remainingbottomtime',rbt(i,1/60))+
      tag('setmarker',marker||undefined);
    if(gas) xml+='<switchmix ref="'+gas+'"/>';
    for(const {id,at} of pressures){
      const value=at(i);
      if(id && value!=null) xml+='<tankpressure ref="'+id+'">'+value*10000+'</tankpressure>';
    }
    xml+=tag('temperature',temp(i,100,27315));
    if(!i && mode) xml+='<divemode type="'+mode+'"/>';
    xml+=tag('nodecotime',ndl(i))+'</waypoint>';
  }
  return wrap('samples',xml);
}

function personal(name:string){
  const [first,...rest]=name.trim().split(/\s+/);
  return wrap('personal',tag('firstname',first)+tag('lastname',rest.join(' ')));
}

export function uddf(book:Collections,now:string){
  const devices=new Map<string,string>(), mixes=new Map<string,string>();
  const gear:string[]=[], gases:string[]=[];
  const suits=new Map<string,string>();
  let count=0;
  function dive(d:MappedDive){
    const rec=d.recordings[0];
    let equipment=tag('leadquantity',d.weight);
    const used=new Set<string>();
    for(const {device} of d.recordings){
      if(!device) continue;
      const {brand,model,serial}=device;
      const key=JSON.stringify([brand,model,serial]);
      const id=devices.get(key) ?? 'computer-'+devices.size;
      if(!devices.has(key)){
        devices.set(key,id);
        gear.push('<divecomputer id="'+id+'"><name/>'+
          (brand ? '<manufacturer id="mfr-'+id+'">'+tag('name',brand)+'</manufacturer>' : '')+
          tag('model',model)+tag('serialnumber',serial)+'</divecomputer>');
      }
      used.add(id);
    }
    for(const id of used) equipment+=link(id);
    const suit=d.extensions.bloop.exposureSuit?.trim();
    if(suit){
      const id=suits.get(suit) ?? 'suit-'+suits.size;
      suits.set(suit,id);
      equipment+=link(id);
    }
    const apparatus=rec?.mode==='open_circuit' ? 'open-scuba' :
      rec?.mode==='closed_circuit'||rec?.mode==='semi_closed' ? 'rebreather' : undefined;
    const before=d.site_uuids.map(id=>link('site-'+id)).join('')+
      d.people.map(p=>link('person-'+p.person_uuid)).join('')+tag('datetime',d.started_at)+
      tag('altitude',rec?.extensions?.bloop.altitude)+wrap('equipmentused',equipment)+
      tag('apparatus',apparatus)+(d.entry_type==='shore'?tag('platform','beach-shore'):'')+
      tag('surfacepressure',pascal(rec?.surface_pressure));
    const refs=new Map<number,string>(), seen=new Map<string,number>();
    let tanks='';
    for(const c of d.cylinders){
      const {oxygen,helium,gas_number}=c;
      const blend=JSON.stringify([oxygen,helium]);
      const n=seen.get(blend) ?? 0;
      seen.set(blend,n+1);
      const key=blend+n;
      const id=mixes.get(key) ?? 'mix-'+mixes.size;
      if(!mixes.has(key)){
        mixes.set(key,id);
        const name=oxygen==null ? 'unrecorded' : oxygen+'% O2'+(helium ? ' '+helium+'% He' : '');
        gases.push('<mix id="'+id+'">'+tag('name',name)+tag('o2',oxygen==null?undefined:oxygen/100)+
          tag('he',helium==null?undefined:helium/100)+'</mix>');
      }
      if(gas_number!=null) refs.set(gas_number,id);
      // Mandatory UDDF fields use zero as the not-recorded sentinel.
      tanks+=wrap('tankdata',link(id)+tag('tankvolume',c.volume==null?undefined:c.volume/1000)+
        tag('tankpressurebegin',pascal(c.start_pressure) ?? 0)+tag('tankpressureend',pascal(c.end_pressure)));
    }
    const lowest=d.bottom_temperature;
    const after=tag('greatestdepth',d.max_depth ?? 0)+tag('averagedepth',d.avg_depth)+
      tag('diveduration',d.submerged_time ?? 0)+tag('lowesttemperature',lowest==null?undefined:lowest+273.15)+
      tag('visibility',d.visibility)+(d.notes && escape(d.notes).trim() ? wrap('notes',tag('para',d.notes)) : '');
    const prefix=count++ ? '' : '<profiledata><repetitiongroup id="rg-1">';
    return prefix+'<dive id="dive-'+d.uuid+'">'+wrap('informationbeforedive',before)+tanks+
      samples(rec,refs)+wrap('informationafterdive',after)+'</dive>';
  }
  function end(){
    const sites=[...book.sites.values()].map(s=>'<site id="site-'+s.uuid+'">'+tag('name',s.name)+
      wrap('geography',tag('location',s.location?.name))+'</site>').join('');
    const buddies=[...book.people.values()].map(p=>'<buddy id="person-'+p.uuid+'">'+personal(p.name)+'</buddy>').join('');
    for(const [name,id] of suits) gear.push('<suit id="'+id+'">'+tag('name',name)+'</suit>');
    const owner=gear.length||buddies ? '<owner id="owner">'+personal('')+wrap('equipment',gear.join(''))+'</owner>' : '';
    return (count ? '</repetitiongroup></profiledata>' : '')+wrap('diver',owner+buddies)+
      wrap('divesite',sites)+wrap('gasdefinitions',gases.join(''))+'</uddf>';
  }
  return {start:'<?xml version="1.0" encoding="UTF-8"?><uddf xmlns="http://www.streit.cc/uddf/3.2/" version="3.2.2">'+
    '<generator><name>bloop</name><type>logbook</type><version>1.0.0</version>'+tag('datetime',now)+'</generator>',dive,end};
}
