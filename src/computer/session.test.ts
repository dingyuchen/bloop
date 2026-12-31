import assert from 'node:assert/strict';
import test from 'node:test';
import { describe, session, type Computer, type State } from './session.ts';
import type { DownloadOutcome } from '../../modules/dive-computer';

const dive={key:'1',raw:'AA==',source:{vendor:'a',product:'b',model:1,libdivecomputer:'test'}};

function storage(events:string[]) {
  return {
    async fingerprints(){return {};},
    async saveRecording(){await Promise.resolve(); events.push('save'); return true;},
    async finishImport(){events.push('finish'); return {added:0,merged:0};},
  };
}

function device(outcome:DownloadOutcome, events:string[]):Computer {
  let listener!:Parameters<Computer['scan']>[0];
  return {
    async scan(e){listener=e;},
    async stopScan(){events.push('stop');},
    async cancelDownload(){events.push('cancel');},
    async downloadDives(){listener.dive(dive);return {outcome,fingerprint:'ab'};},
  };
}

test('save before finishing for every outcome, even after leaving',async()=>{
  for (const outcome of ['completed','noNewDives','busy','cancelled','interrupted','connectFailed','failed'] as const) {
    const events:string[]=[];
    const task=session(device(outcome,events),storage(events),()=>{});
    await task.scan();
    const done=task.download('1');
    await Promise.resolve();
    task.close();
    await done;
    assert.deepEqual(events,['stop','cancel','save','finish']);
  }
});

test('failed save leaves download available',async()=>{
  const events:string[]=[];
  const states:State[]=[];
  const computer=device('completed',events);
  const task=session({...computer,async downloadDives(id,previous){
    const result=await computer.downloadDives(id,previous);
    await new Promise(setImmediate);
    return result;
  }},{
    ...storage(events),
    async saveRecording(){throw Error();},
    async finishImport(result){assert.equal(result.fingerprint,undefined); events.push('finish');return {added:0,merged:0};},
  },s=>states.push(s));
  await task.scan();
  await task.download('1');
  assert.deepEqual(events,['stop','cancel','finish']);
  const state=states.at(-1);
  assert.ok(state?.phase==='result' && state.message.includes('save'));
});

test('results say only what happened',()=>{
  assert.equal(describe({added:3,merged:1},'completed'),'3 dives added. 1 matched a dive you had already logged.');
  assert.equal(describe({added:0,merged:2},'completed'),'2 dives matched dives you had already logged.');
  assert.equal(describe({added:0,merged:0},'completed'),'No new dives found.');
  assert.equal(describe({added:1,merged:0},'interrupted'),
    '1 dive added. Connection lost. Keep the computer nearby and try again for the rest.');
  assert.match(describe({added:0,merged:0},'connectFailed'),/^Couldn’t connect/);
});

test('a new session waits until the last one has finished saving',async()=>{
  const events:string[]=[];
  let finish=()=>{};
  const slow={...device('completed',events),
    downloadDives:()=>new Promise<{outcome:'completed'}>(resolve=>{
      finish=()=>resolve({outcome:'completed'});
    })};
  const save=storage(events);
  const first=session(slow,save,()=>{});
  await first.scan();
  const done=first.download('1');
  await Promise.resolve();
  first.close();
  const second=session({...slow,async scan(){events.push('scan');}},save,()=>{});
  const scanned=second.scan();
  await new Promise(setImmediate);
  assert.ok(!events.includes('scan'));
  finish();
  await Promise.all([done,scanned]);
  assert.deepEqual(events,['stop','cancel','finish','scan']);
});

test('Bluetooth off stays on screen and turning on keeps found computers',async()=>{
  const states:State[]=[];
  let events!:Parameters<Computer['scan']>[0];
  const task=session({...device('completed',[]),async scan(e){events=e;}},storage([]),s=>states.push(s));
  await task.scan();
  const devices=[{id:'1',name:'Perdix'}];
  events.bluetooth({state:'on'});
  events.devices({devices});
  events.bluetooth({state:'on'});
  assert.deepEqual(states.at(-1),{phase:'searching',devices});
  events.bluetooth({state:'off'});
  events.devices({devices:[]});
  assert.deepEqual(states.at(-1),{phase:'off'});
});

test('empty download still finishes',async()=>{
  const events:string[]=[];
  const states:State[]=[];
  const task=session({...device('completed',events),async downloadDives(){return {outcome:'completed'};}},
    storage(events),s=>states.push(s));
  await task.scan();
  await task.download('1');
  assert.deepEqual(events,['stop','finish']);
  assert.deepEqual(states.at(-1),{phase:'result',message:'No new dives found.',retry:false});
});

test('a previously saved key still reaches finishImport on retry',async()=>{
  const keys:string[]=[];
  const task=session(device('completed',[]),{
    ...storage([]),
    async saveRecording(){return false;},
    async finishImport(_,received){keys.push(...received);return {added:1,merged:0};},
  },()=>{});
  await task.scan();
  await task.download('1');
  assert.deepEqual(keys,[dive.key]);
});
