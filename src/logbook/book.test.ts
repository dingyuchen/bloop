import test from 'node:test';
import assert from 'node:assert/strict';
import type { Dive } from '../capture/contracts';
import { applyEdit, saveTokens, change, ordered, queue, trips } from './book.ts';
import { fieldSpeech } from './fieldSpeech.ts';

const today='2026-09-20';
function dive(day:number, location='Bali'):Dive {
  return {id:String(day),fields:{date:'2026-09-'+String(day).padStart(2,'0'),location},
    createdAt:today, updatedAt:today, transcript:''};
}
test('oldest first, adjacent gaps up to four days',()=>{
  const rows=ordered([dive(6),dive(12),dive(1),dive(5),dive(11,'Komodo'),dive(18)]);
  assert.deepEqual(trips(rows).map(g=>g.map(d=>d.id)),[['18'],['12'],['11'],['6','5','1']]);
});
test('save sequence survives failure and restores previous snapshot',async()=>{
  const enqueue=queue();
  const original=dive(1);
  const edited=change(original,{location:'Komodo'});
  const writes:string[]=[];
  const first=enqueue(async()=>{
    await new Promise(r=>setTimeout(r,10));
    writes.push(edited.fields.location!);
  });
  const failed=assert.rejects(enqueue(async()=>{throw Error('disk');}));
  const undo=enqueue(async()=>{writes.push(original.fields.location!);});
  await Promise.all([first,failed,undo]);
  assert.deepEqual(writes,['Komodo','Bali']);
});
test('spoken measurements and invalid values',()=>{
  const depth=(s:string)=>fieldSpeech('maxDepth',s,{maxDepth:{value:10,unit:'feet'}},today);
  assert.deepEqual(depth('twenty six'),{value:26,unit:'feet'});
  assert.deepEqual(depth('make it 26 meters'),{value:26,unit:'meters'});
  assert.deepEqual(depth('ninety two feet'),{value:92,unit:'feet'});
  assert.equal(depth('no idea'),undefined);
  assert.equal(fieldSpeech('durationMinutes','forty minutes',{},today),40);
});
test('date, time, lists, free text',()=>{
  assert.equal(fieldSpeech('date','yesterday',{},today),'2026-09-19');
  assert.equal(fieldSpeech('date','May 3rd',{},today),'2026-05-03');
  assert.equal(fieldSpeech('startTime','nine thirty pm',{},today),'21:30');
  assert.deepEqual(fieldSpeech('buddies','remove Kenji',{buddies:['Kenji','Ana']},today),['Ana']);
  assert.deepEqual(fieldSpeech('marineLife','add rays and turtles',{marineLife:['sharks']},today),['sharks','Rays','Turtles']);
  assert.equal(fieldSpeech('notes','Lovely dive.',{},today),'Lovely dive.');
  assert.equal(fieldSpeech('siteName','Blue Corner',{},today),'Blue Corner');
});
test('editing date changes position, with time breaking ties',()=>{
  const first=dive(2);
  const second=change(dive(3),{startTime:'07:30'});
  const moved=change(first,{date:second.fields.date,startTime:'10:00'});
  assert.deepEqual(ordered([moved,second]).map(d=>d.id),[second.id,first.id]);
  assert.equal(fieldSpeech('date','February 30',{},today),undefined);
  assert.equal(fieldSpeech('startTime','eight oh five am',{},today),'08:05');
  assert.equal(fieldSpeech('oxygenPercent','air',{},today),21);
});

test('only the most recent save can publish Undo',()=>{
  const token=saveTokens();
  const first=token(), second=token();
  assert.ok(second());
  assert.ok(!first());
  token();
  assert.ok(!second());
});

test('edits and Undo merge into current fields and restore suggestions',()=>{
  const original=change(dive(1),{siteName:'Original',notes:'typed'});
  const old={candidates:[],location:'Bali'};
  for(const previous of [undefined,old]){
    const pending=new Map();
    if(previous) pending.set(original.id,previous);
    const {next,undo}=applyEdit(original,{id:original.id,fields:{siteName:'New',location:undefined},
      suggestions:{candidates:[]}},pending);
    assert.equal(next.fields.notes,'typed');
    assert.equal(next.fields.location,undefined);
    const restored=applyEdit(change(next,{notes:'later'}),undo,pending).next;
    assert.deepEqual(restored.fields,{...original.fields,notes:'later'});
    assert.equal(pending.get(original.id),previous);
  }
});

test('equal dates sort by creation then id without mutating input',()=>{
  const rows=['b','a','c'].map(id=>({...dive(1),id,createdAt:id==='c'?'2026-09-01':today}));
  assert.deepEqual(ordered(rows).map(d=>d.id),['c','a','b']);
  assert.equal(rows[0].id,'b');
});

test('undated dives group together but separate from dated dives on either side',()=>{
  const unknown={...dive(2),createdAt:'',fields:{location:'Bali'}};
  assert.deepEqual(trips([dive(1),unknown,{...unknown,id:'3'},dive(4)]).map(g=>g.length),[1,2,1]);
});

test('blank locations cannot group dives',()=>{
  assert.equal(trips([dive(1,'  '),dive(2,'  ')]).length,2);
});
