import test from 'node:test';
import assert from 'node:assert/strict';
import type { ComputerDive } from '../../modules/dive-computer';
import { matchDives, toFields } from './merge.ts';

import { shown } from '../storage/row.ts';

const date='2025-05-01';
const d={key:'a',date,startTime:'09:00',durationSeconds:1800,maxDepth:30,profile:[]};
const e={id:'1',createdAt:'',updatedAt:'',transcript:'',fields:{date,startTime:'09:30'}};

test('metric readings, air and absent values',()=>{
  const data:ComputerDive={started_at:date+'T09:00:00',submerged_time:10,max_depth:30.26,
    recordings:[{extensions:{bloop:{temperature_minimum:20.14}}}]};
  const computer=toFields({...data,cylinders:[{start_pressure:207.8,oxygen:20.9}]});
  assert.deepEqual(computer,{date,startTime:'09:00',durationMinutes:1,
    maxDepth:{value:30.3,unit:'meters'},waterTemperature:{value:20.1,unit:'celsius'},
    startPressure:{value:208,unit:'bar'},oxygenPercent:21});
  assert.equal(toFields({...data,cylinders:[{oxygen:32.27}]}).oxygenPercent,32.3);
  assert.equal(toFields({...data,cylinders:[{oxygen:18,helium:45}]}).oxygenPercent,undefined);
  const multi=toFields({...data,cylinders:[{oxygen:21,start_pressure:210},{oxygen:50}]});
  assert.equal(multi.startPressure,undefined);
  assert.equal(multi.oxygenPercent,undefined);
  assert.equal(shown({computer,fields:{durationMinutes:40}}).durationMinutes,40);
  assert.equal(shown({computer,fields:{startTime:undefined}}).startTime,'09:00');
});

test('compare clock, depth in feet and duration before matching',()=>{
  const fields={...e.fields,maxDepth:{unit:'feet' as const,value:100},durationMinutes:40};
  const log=[{...e,fields}];
  assert.equal(matchDives([d],log).get('a'),log[0]);
  for (const change of [{startTime:'08:59'},{maxDepth:27},{durationSeconds:1199},{date:'2025-05-02'}])
    assert.equal(matchDives([{...d,...change}],log).size,0);
  assert.equal(matchDives([d],log,new Set(['1'])).size,0);
});

test('reject ambiguity on either side and count linked dives for untimed matches',()=>{
  const untimed={...e,fields:{date}};
  const other={...e,id:'2'};
  assert.equal(matchDives([d],[untimed]).size,1);
  assert.equal(matchDives([d],[untimed,other],new Set(['2'])).size,0);
  assert.equal(matchDives([d],[e,other]).size,0);
  for (const entry of [untimed,e]) assert.equal(matchDives([d,{...d,key:'b'}],[entry]).size,0);
});
