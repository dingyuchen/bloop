import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { tripFor } from '../logbook/book.ts';
import { positionLookup } from '../sites/match.ts';
import { details } from './details.ts';

const reef={id:'a',name:'Reef',aliases:['The Réef'],country:'Malta',area:'Gozo',places:[],latitude:35,longitude:14};
const find=positionLookup([reef,{...reef,id:'b',country:'Fiji',area:null}]);

test('only unique exact names or aliases in the right place get dots',()=>{
  assert.equal(find('Reef','Fiji')?.id,'b');
  assert.equal(find('The reef','Gozo, Malta')?.id,'a');
  assert.equal(find('Reef'),undefined);
  assert.equal(find('Reef','Palau'),undefined);
  assert.equal(find('Unknown','Malta'),undefined);
});

test('any trip member opens the full trip in date order, preserving depth units',()=>{
  const dives=['11','02','01'].map(id=>({id,createdAt:'',updatedAt:'',transcript:'',
    fields:{date:'2026-08-'+id,location:'Gozo',siteName:id==='02'?'The Reef':'Reef'},
    computer:{maxDepth:id==='02'?{value:60,unit:'feet' as const}:{value:20,unit:'meters' as const}}}));
  for(const id of ['01','02']){
    const group=tripFor(dives,id);
    assert.deepEqual(group.map(d=>d.id),['01','02']);
    const trip=details(group,find);
    assert.equal(trip.sites[0].count,2);
    assert.equal(trip.metrics.at(-1)?.[1],'20 m');
  }
  assert.deepEqual(tripFor(dives,'gone'),[]);
});

test('known location parts must all agree, unknown parts alone cannot identify a site',()=>{
  const lookup=positionLookup(JSON.parse(readFileSync('src/sites/sites.json','utf8')));
  assert.ok(lookup('Thistlegorm','Red Sea, Egypt'));
  assert.ok(lookup('Hilma Hooker','Kralendijk, Bonaire'));
  assert.equal(lookup('Thistlegorm','Red Sea'),undefined);
  assert.equal(lookup('Shark Reef','Dahab, Egypt'),undefined);
  assert.equal(lookup('Blue Rock Quarry','South Africa'),undefined);
});

test('computer positions win, with separate distances for listed and repeated dives',()=>{
  const dives=['Reef','Reef','Reef','Reef','','',''].map((siteName,i)=>({
    id:String(i),createdAt:'',updatedAt:'',transcript:'',fields:{siteName,location:'Gozo'}
  }));
  const points=new Map([0,35.008,35.01,35.011,36,36.001,36.002].map((latitude,i)=>
    [String(i),{latitude,longitude:latitude?14:0}]));
  const trip=details(dives,find,points);
  assert.deepEqual(trip.sites.map(s=>[s.latitude,s.count]),[[35.008,2],[35.01,2],[36,2],[36.002,1]]);
});

test('the trip scrolls through the bottom inset and pads its last row',()=>{
  const page=readFileSync('src/app/trip/[id].tsx','utf8');
  assert.match(page,/SafeAreaView edges=\{\['top','left','right'\]/);
  assert.match(page,/contentContainerStyle=\{\{paddingBottom:bottom/);
});

test('position query reads only requested summaries in recording order without a profile column',()=>{
  const source=readFileSync('src/storage/index.ts','utf8');
  const sql=source.match(/function positions[^\x60]+\x60([^\x60]+)\x60/)?.[1];
  assert.ok(sql);
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE recordings(dive_id TEXT,summary TEXT)');
  for(const [id,latitude] of [['a',1],['b',2],['a',3]]){
    db.prepare('INSERT INTO recordings VALUES (?,?)').run(id,JSON.stringify({entry_position:{latitude,longitude:4}}));
  }
  assert.deepEqual(db.prepare(sql).all('["a"]').map(r=>[r.latitude,r.longitude]),[[1,4],[3,4]]);
  db.close();
});

test('a unique name alone cannot place a dot',()=>{
  const lookup=positionLookup([reef]);
  for(const place of [undefined,null,'','   ']) assert.equal(lookup('Reef',place),undefined);
});

test('trip titles trim locations and fall back for blanks',()=>{
  const title=(location:string)=>details([{id:'a',createdAt:'',updatedAt:'',transcript:'',fields:{location}}],find).title;
  assert.equal(title('   '),'Unknown place');
  assert.equal(title(' Gozo '),'Gozo');
});

test('nonpositive depths do not set Deepest',()=>{
  const dives=[0,-1].map(value=>({id:String(value),createdAt:'',updatedAt:'',transcript:'',
    fields:{maxDepth:{value,unit:'meters' as const}}}));
  assert.deepEqual(details(dives,find).metrics,[['Dives','2']]);
});
