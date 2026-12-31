import assert from 'node:assert/strict';
import test from 'node:test';
import type { Dive, DiveDraft } from '../capture/contracts';
import { hours } from '../logbook/totals.ts';
import { grid, periods, pickedIndex, spoken, summary } from './summary.ts';

function dive(id:string, fields:DiveDraft):Dive {
  return {id,fields,createdAt:'',updatedAt:'',transcript:''};
}

test('unknown dates contribute only to lifetime totals, not the calendar',()=>{
  const book = periods([
    dive('a',{date:'2026-01-01',durationMinutes:20,location:'Koh Tao'}),
    dive('b',{date:'2025-12-31',durationMinutes:40,location:' kohtao '}),
    dive('c',{durationMinutes:2}),
  ]);
  assert.equal(summary(book).detail,'1 h 2 min underwater, 1 place');
  assert.deepEqual(summary(book).bars,[{name:'2025',minutes:40},{name:'2026',minutes:20}]);
  const year = summary(book,'2026');
  assert.equal(year.count,1);
  assert.deepEqual(year.bars[0],{name:'January',minutes:20});
  assert.equal(year.records[0].caption,'Koh Tao, 1 Jan');
});

test('single year uses months, counts each spelling once per dive and uses shared displayed fields',()=>{
  const a = dive('a',{marineLife:['ray','RAY'],durationMinutes:10});
  a.computer = {date:'2026-08-01',durationMinutes:60};
  const stats = summary(periods([a,dive('b',{marineLife:['Ray']}),dive('c',{marineLife:['Ray']})]));
  assert.equal(stats.monthly,true);
  assert.deepEqual(stats.bars[7],{name:'August',minutes:10});
  assert.deepEqual(stats.seen,[{name:'Ray',count:3}]);
});

test('records compare units, keep original values and break ties in chronological order',()=>{
  const date = '2024-01-01';
  const stats = summary(periods([
    dive('later',{date,startTime:'11:00',maxDepth:{value:31,unit:'meters'},durationMinutes:42,
      waterTemperature:{value:55,unit:'fahrenheit'}}),
    dive('first',{date,startTime:'09:00',maxDepth:{value:100,unit:'feet'},durationMinutes:42,
      waterTemperature:{value:15,unit:'celsius'}}),
    dive('next',{date:'2025-02-01',maxDepth:{value:110,unit:'feet'}}),
    dive('last',{date:'2025-02-01'}),
  ]));
  assert.deepEqual(stats.records.map(r=>[r.id,r.value]),[
    ['next','110 ft'],['first','42 min'],['later','55 °F'],['first','2 dives'],
  ]);
  assert.equal(stats.records[0].caption,'Unnamed dive, 1 Feb 2025');
});

test('grid uses minutes below an hour and whole hours above it',()=>{
  assert.deepEqual(grid(9),[4,8,12]);
  assert.deepEqual(grid(426),[240,480]);
  assert.deepEqual(grid(12000),[4800,9600,14400]);
  assert.equal(spoken(348),'5 hours 48 minutes');
});

test('a removed year falls back to All time with gaps in the calendar',()=>{
  const book = periods([dive('a',{date:'2024-01-01',durationMinutes:20}),
    dive('b',{date:'2026-01-01',durationMinutes:10})]);
  assert.deepEqual(summary(book,'2025'),summary(book));
  assert.deepEqual(summary(book).bars,[{name:'2024',minutes:20},{name:'2025',minutes:0},{name:'2026',minutes:10}]);
});

test('nonpositive measurements add no time and set no records',()=>{
  const stats = summary(periods([-10,0].map((value,i)=>dive(String(i),{
    date:'2026-01-0'+(i+1),durationMinutes:value,maxDepth:{value,unit:'meters'},
  }))));
  assert.equal(stats.detail,'');
  assert.equal(stats.bars[0].minutes,0);
  assert.deepEqual(stats.records,[]);
  assert.equal(hours(-61),'0 min');
});

test('busiest day prefers the location and falls back to the site',()=>{
  const date = '2026-12-26';
  for (const location of ['Palau',' ']) {
    const book = periods([dive('a',{date,location,siteName:'Wall'}),dive('b',{date})]);
    assert.equal(summary(book,'2026').records[0].caption,(location.trim() || 'Wall')+', 26 Dec');
  }
});

test('a missing or empty selection falls back to the longest bar',()=>{
  const bars = [{name:'January',minutes:10},{name:'February',minutes:0},{name:'March',minutes:20}];
  assert.equal(pickedIndex(bars,'April'),2);
  assert.equal(pickedIndex(bars,'February'),2);
  assert.equal(pickedIndex(bars,'January'),0);
});

test('busiest day uses the first available location but opens the first dive',()=>{
  const date='2026-12-26';
  const book=periods([dive('a',{date,siteName:'Wall'}),dive('b',{date,location:' Palau '}),
    dive('c',{date,location:'Koror'})]);
  const record=summary(book,'2026').records[0];
  assert.equal(record.caption,'Palau, 26 Dec');
  assert.equal(record.id,'a');
});
