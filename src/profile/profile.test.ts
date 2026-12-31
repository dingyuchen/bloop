import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { adjustment, markers, preview, spokenTime, axisEnd, ceilingSeries, channels, grid, noStop, reader, reduce } from './profile.ts';

test('bucket extremes stay in time order including narrow spikes',()=>{
  const times=Array.from({length:24000},(_,i)=>i);
  const values=times.map(()=>20);
  values[203]=900;
  values[204]=0;
  const points=reduce({times,values},23999,350);
  assert.ok(points.length<=353);
  assert.deepEqual(points.filter(p=>p.value!==20),[{time:203,value:900},{time:204,value:0}]);
});

test('latest sample expires across a long gap',()=>{
  const read=reader({times:[10,20,30,50000],values:[0,2,3,4]});
  assert.equal(read(9),undefined);
  assert.equal(read(10),0);
  assert.equal(read(29),2);
  assert.equal(read(15030),3);
  assert.equal(read(15031),undefined);
  assert.equal(read(50000),4);
});

test('axis trims surface logging but never extends a recording',()=>{
  const times=[0,10000,20000,200000];
  assert.equal(axisEnd({times,values:[0,500,50,0]}),25000);
  assert.equal(axisEnd({times,values:[0,500,50,200]}),200000);
});

test('a positive ceiling overrides no-stop time',()=>{
  assert.equal(noStop(120,0,false),'2 min');
  assert.equal(noStop(0,300,false),'Deco 3 m');
  assert.equal(noStop(undefined,undefined,true),'—');
});

test('feet ticks use feet intervals',()=>{
  assert.deepEqual(grid(2000,true),[20,40,60]);
  assert.deepEqual(grid(3100,true),[50,100]);
  assert.deepEqual(grid(3000,false),[10,20,30]);
});

test('tank switches at the event even with both transmitters active',()=>{
  const [tank]=channels({duration:100,pressures:[1,2].map(gas_number=>({gas_number,times:[0],values:[gas_number*500]})),
    events:[{time:30,type:'gas_switch',gas_number:2}]},100,300);
  assert.equal(tank.read(29),500);
  assert.equal(tank.read(30),1000);
});

test('resuming NDL clears the previous ceiling immediately',()=>{
  const series=ceilingSeries({duration:500,ndl:{times:[0,300],values:[60,90]},
    ceiling:{times:[100,200],values:[300,300]}})!;
  assert.equal(reader(series)(299),300);
  assert.equal(reader(series)(300),0);
});

test('zero NDL holds a sparse ceiling until positive NDL or explicit clearance',()=>{
  const read=reader(ceilingSeries({duration:700000,ceiling:{times:[10000,610000,620000],values:[300,600,0]},
    ndl:{times:[0,20000,30000,40000,600000],values:[90,0,0,0,60]}})!);
  assert.equal(read(20000),300);
  assert.equal(read(590000),300);
  assert.equal(read(600000),0);
  assert.equal(read(620000),0);
});

test('ceiling alone supplies a reading without a chart',()=>{
  const ceiling={times:[1000],values:[300]};
  const [c]=channels({duration:120000,ceiling},120000,300);
  assert.equal(c.lines.length,0);
  const read=reader(ceilingSeries({duration:120000,ceiling})!);
  assert.equal(noStop(c.read(0),read(0),false),'—');
  assert.equal(noStop(c.read(110000),read(110000),false),'Deco 3 m');
});

test('tank follows cylinder order and ignores incomplete switches',()=>{
  const pressures=[2,1].map(gas_number=>({gas_number,times:[0],values:[gas_number*500]}));
  const [tank]=channels({duration:100,pressures,events:[{type:'gas_switch',time:20,gas_number:2},
    {type:'gas_switch',time:30},{type:'gas_switch',time:50,gas_number:3}]},100,300,[{gas_number:3},{gas_number:1}]);
  assert.equal(tank.read(0),500);
  assert.equal(tank.read(40),1000);
  assert.equal(tank.read(50),undefined);
  assert.equal(channels({duration:100,pressures},100,300,[{gas_number:2}])[0].read(0),1000);
});

test('a zero ceiling does not add No-stop',()=>{
  assert.deepEqual(channels({duration:150000,ceiling:{times:[0],values:[0]}},120000,300),[]);
});

test('an off-chart ceiling does not add No-stop',()=>{
  assert.deepEqual(channels({duration:150000,ceiling:{times:[121000],values:[300]}},120000,300),[]);
});

test('a safety event just before the first sample uses the recorded start',()=>{
  const {labels}=markers({duration:200000,events:[{type:'safety_stop',time:9000}],
    extensions:{bloop:{stops:[{time:10000,depth:500,duration:180,kind:'safety'}]}}});
  assert.deepEqual(labels,[{time:10000,label:'Safety stop'}]);
});

test('a zero-duration stop matches a nearby event and keeps a separate unflagged stop',()=>{
  const {labels}=markers({duration:400000,events:[{type:'safety_stop',time:11000},{type:'safety_stop',time:210000}],
    extensions:{bloop:{stops:[{time:10000,depth:500,duration:0,kind:'safety'}]}}});
  assert.deepEqual(labels.map(l=>l.time).sort((a,b)=>a-b),[10000,210000]);
});

test('event-only safety stops are marked at the beginning',()=>{
  const {labels}=markers({duration:200000,events:[
    {type:'safety_stop',time:10000,extensions:{bloop:{type:10,flags:1,value:0}}},
    {type:'safety_stop',time:190000,extensions:{bloop:{type:10,flags:2,value:0}}}]});
  assert.deepEqual(labels,[{time:10000,label:'Safety stop'}]);
});

test('gas markers and overlapping safety reports',()=>{
  const cylinders=[{oxygen:100},{oxygen:18,helium:45},{oxygen:21},{oxygen:32}].map((c,gas_number)=>({...c,gas_number}));
  const {labels}=markers({duration:200000,events:[
    ...cylinders.map(({gas_number})=>({type:'gas_switch' as const,time:gas_number,gas_number})),
    {type:'safety_stop',time:1000}],extensions:{bloop:{stops:[{time:1000,depth:500,duration:180,kind:'safety'}]}}},cylinders);
  assert.deepEqual(labels.map(l=>l.label),['O2','Tx 18/45','Air','EAN32','Safety stop']);
});

test('short dives have finer adjustments and spoken seconds',()=>{
  assert.equal(adjustment(90000),4500);
  assert.equal(adjustment(600000),60000);
  assert.equal(spokenTime(30000),'30 seconds');
});

test('paging shares pending and completed preview work',async()=>{
  const key={};
  let calls=0;
  const load=async()=>{ calls++; return {times:[0],values:[500]}; };
  const first=preview(key,300,load);
  await Promise.all([first,preview(key,300,load)]);
  assert.equal((await preview(key,300,load))?.peak.value,500);
  assert.equal(calls,1);
});

test('preview query returns only the first nonempty depth series for this dive',()=>{
  const source=readFileSync('src/storage/index.ts','utf8');
  const sql=source.match(/function loadDepth[^`]+`([^`]+)`/)?.[1];
  assert.ok(sql);
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE recordings(dive_id TEXT,summary TEXT,profile TEXT)');
  const insert=db.prepare("INSERT INTO recordings VALUES (?,'{}',?)");
  for (const [id,times] of [['b',[5]],['a',[]],['a',[10]],['a',[20]]] as const)
    insert.run(id,JSON.stringify({depth:{times},ndl:{times}}));
  assert.deepEqual(db.prepare(sql).all('a').map(row=>({...row})),[{depth:'{"times":[10]}'}]);
  db.close();
});
