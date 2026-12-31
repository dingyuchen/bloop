import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Dive } from '../capture/contracts';
import { collections, divejson, mapDive as map } from './divejson.ts';
import { uddf } from './uddf.ts';

function mapDive(...args:Parameters<typeof map>){
  const dive=map(...args);
  assert.ok(dive);
  return dive;
}

const now='2026-10-10T12:00:00Z';
const row:Dive={id:'a',createdAt:now,updatedAt:now,transcript:'voice',fields:{date:'2026-10-09'}};
const input={
  key:'1',source:{vendor:'A',product:'B',model:1,libdivecomputer:'1'},
  dive:{
    started_at:'2026-10-09T10:10:10',max_depth:12,
    cylinders:[{oxygen:21,volume:12,gas_number:0}],
    recordings:[{profile:{
      duration:1000,depth:{times:[0,1000],values:[0,1234]},
      temperature:{times:[900],values:[2000]},
      pressures:[{times:[0],values:[2050],gas_number:0}],
      events:[{time:1000,type:'gas_switch',gas_number:0}],
    }}],
  },
} satisfies Parameters<typeof mapDive>[1][number];

test('date only and stable collection references across dives',()=>{
  const book=collections(),writer=divejson(book,now);
  const fields={...row.fields,buddies:['Sam'],marineLife:['ray'],siteName:'Bay'};
  const d=mapDive({...row,fields},[],book);
  const other=mapDive({...row,fields,id:'b'},[],book);
  const doc=JSON.parse(writer.start+writer.dive(d,0)+writer.dive(other,1)+writer.end());
  assert.equal(d.started_at,row.fields.date);
  assert.equal(doc.people.length,1);
  assert.equal(doc.people[0].uuid,'999a68e3-bf20-57ad-9084-baeab0e85ef4');
  assert.equal(other.people[0].person_uuid,doc.people[0].uuid);
  assert.equal(d.sightings[0].species_uuid,doc.species[0].uuid);
  assert.equal(d.site_uuids[0],doc.sites[0].uuid);
  assert.deepEqual(d.cylinders,[]);
});

test('diver overrides and independent gas references',()=>{
  const d=mapDive({...row,fields:{maxDepth:{value:100,unit:'feet'},oxygenPercent:32,
    startPressure:{value:3000,unit:'psi'}}},[input,input],collections());
  assert.equal(d.max_depth,30.48);
  assert.deepEqual(d.extensions.bloop.entered.startPressure,{value:3000,unit:'psi'});
  assert.equal(d.cylinders[0].start_pressure?.toFixed(2),'206.84');
  assert.deepEqual(d.cylinders.map(c=>c.oxygen),[32,21]);
  d.recordings.forEach(({profile},i)=>{
    assert.equal(profile?.pressures?.[0].gas_number,i);
    assert.equal(profile?.events?.[0].gas_number,i);
  });
  assert.equal(input.dive.cylinders[0].gas_number,0);
});

test('UDDF keeps depth axis, SI scales and valid XML text',()=>{
  const book=collections();
  const d=mapDive({...row,fields:{notes:'🐠<&\u0001'}},[input],book);
  const w=uddf(book,now);
  const xml=w.start+w.dive(d)+w.end();
  assert.equal(xml.match(/<waypoint>/g)?.length,2);
  for(const str of ['<depth>12.34</depth><divetime>1</divetime>','<temperature>293.15</temperature>',
    '<tankvolume>0.012</tankvolume>','<tankpressure ref="mix-0">20500000</tankpressure>',
    '<switchmix ref="mix-0"/>','<para>🐠&lt;&amp;</para>']) assert.ok(xml.includes(str),str);
});

function xmlFor(d:ReturnType<typeof mapDive>){
  const writer=uddf(collections(),now);
  return writer.start+writer.dive(d)+writer.end();
}

const cold={...input,dive:{...input.dive,recordings:[{extensions:{bloop:{temperature_minimum:12}}}]}} satisfies Parameters<typeof mapDive>[1][number];

test('edited water temperature wins over the recorded minimum',()=>{
  const d=mapDive({...row,fields:{waterTemperature:{value:20,unit:'celsius'}}},[cold],collections());
  assert.match(xmlFor(d),/<lowesttemperature>293.15</);
  assert.equal(d.recordings[0].extensions?.bloop.temperature_minimum,12);
});

test('start keeps recorded seconds and offset until the diver changes the time',()=>{
  const recorded={...input,dive:{...input.dive,started_at:'2026-10-09T10:10:30+09:00'}};
  const start=(fields:Dive['fields'])=>mapDive({...row,computer:{date:'2026-10-09',startTime:'10:10'},fields},
    [recorded],collections()).started_at;
  assert.equal(start({}),'2026-10-09T10:10:30+09:00');
  assert.equal(start({startTime:'11:00'}),'2026-10-09T11:00:00');
  assert.equal(start({date:'2026-10-08'}),'2026-10-08T10:10:30+09:00');
});

test('DiveJSON falls back to the recorded minimum',()=>{
  assert.equal(mapDive(row,[cold],collections()).bottom_temperature,12);
});

test('invalid entries preserve computer values and never create empty tanks',()=>{
  const bad:Dive={...row,fields:{oxygenPercent:120,startPressure:{value:400,unit:'bar'},durationMinutes:0}};
  const cylinders=[{oxygen:21,start_pressure:200}];
  const d=mapDive(bad,[{...input,dive:{...input.dive,cylinders,submerged_time:123}}],collections());
  assert.deepEqual(d.cylinders,cylinders);
  assert.equal(d.submerged_time,123);
  assert.deepEqual(mapDive(bad,[],collections()).cylinders,[]);
});

test('empty XML notes are omitted',()=>{
  for(const notes of ['','\u0001\t']) assert.doesNotMatch(xmlFor(mapDive({...row,fields:{notes}},[],collections())),/<notes>/);
});

test('labelled alarms are not markers',()=>{
  const d=mapDive(row,[input],collections());
  for(const type of ['ascent_rate','ceiling_violation','safety_stop_mandatory'] as const){
    d.recordings[0].profile={duration:1000,depth:input.dive.recordings[0].profile.depth,events:[{time:0,type,label:'alert'}]};
    assert.match(xmlFor(d),/<alarm>/);
    assert.doesNotMatch(xmlFor(d),/<setmarker>/);
  }
});

test('gas switches snap across sparse samples',()=>{
  const d=mapDive(row,[input],collections());
  d.recordings[0].profile={duration:10000,depth:{times:[0,1000,2000,10000],values:[0,10,20,30]},
    events:[{time:7000,type:'gas_switch',gas_number:0}]};
  assert.match(xmlFor(d),/<divetime>10<\/divetime><switchmix/);
});

test('different computers can share a serial',()=>{
  const d=mapDive(row,[input,input],collections());
  d.recordings.forEach((r,i)=>r.device={brand:'A',model:String(i),serial:'1'});
  assert.equal(xmlFor(d).match(/<divecomputer /g)?.length,2);
});

for(const expected of ['<name>5mm</name>','<altitude>100</altitude>','<apparatus>open-scuba</apparatus>']){
  test('no profile carries '+expected,()=>{
    const d=mapDive({...row,fields:{exposureSuit:'5mm'}},[input],collections());
    d.recordings[0]={mode:'open_circuit',extensions:{bloop:{altitude:100}}};
    assert.ok(xmlFor(d).includes(expected));
  });
}

async function mockExport(){
  const fs= 'data:text/javascript,'+encodeURIComponent(`
    export const Paths={cache:{list:()=>entries.slice()}}, entries=[], shared=[];
    export class Directory {
      constructor(parent,name){ this.name=name; this.uri=name }
      create(){ entries.push(this) }
      delete(){ entries.splice(entries.indexOf(this),1); throw Error('cleanup') }
    }
    export class File extends Directory {
      constructor(parent,name){ super(parent,name); this.uri=parent.uri+'/'+name; this.parent=parent }
      create(){}
      open(){ return {writeBytes:b=>this.parent.text=(this.parent.text||'')+new TextDecoder().decode(b),close(){}} }
    }
    export const Share={share:({url})=>shared.push(url)};
    export const loadRecordings=async()=>[];
  `);
  const hooks=registerHooks({resolve(id,ctx,next){
    if(['expo-file-system','react-native','../storage'].includes(id)) return {url:fs,shortCircuit:true};
    if(['./uddf','./divejson','../capture/extraction/align'].includes(id)) id+='.ts';
    return next(id,ctx);
  }});
  try {
    const {exportDives}=await import('./index.ts');
    const {entries,shared,Share}=await import(fs);
    entries.length=shared.length=0;
    return {exportDives,entries,shared,Share};
  } finally {
    hooks.deregister();
  }
}

test('concurrent shares survive until next export and cleanup cannot mask errors',async()=>{
  const {exportDives,entries,shared,Share}=await mockExport();
  await Promise.all([exportDives('uddf',[row]),exportDives('uddf',[row])]);
  assert.equal(entries.length,2);
  assert.notEqual(shared[0],shared[1]);
  assert.match(shared[0],/\/bloop-\d{4}-\d{2}-\d{2}\.uddf$/);
  const share=Share.share;
  try {
    Share.share=()=>{throw Error('share failed')};
    await assert.rejects(exportDives('uddf',[row]),/share failed/);
    assert.equal(entries.length,0);
  } finally {
    Share.share=share;
  }
});

test('missing dates are counted and remaining dives still share',async()=>{
  const {exportDives,shared,entries}=await mockExport();
  const bad={...row,fields:{},createdAt:''};
  assert.equal(await exportDives('divejson',[bad,row,{...bad,createdAt:'broken'}]),2);
  assert.equal(shared.length,1);
  assert.equal(JSON.parse(entries[0].text).dives.length,1);
});

test('nothing is shared when every dive lacks a date',async()=>{
  const {exportDives,shared,entries}=await mockExport();
  assert.equal(await exportDives('uddf',[{...row,fields:{},createdAt:''}]),1);
  assert.equal(shared.length,0);
  assert.equal(entries.length,0);
});
