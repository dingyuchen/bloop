import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, labels, markers, nearest, projection, shoreline } from './layout.ts';

function site(longitude:number) {
  return {longitude,latitude:-17,name:'Reef',id:String(longitude),count:1};
}

test('the short way across Fiji has the same projection and scale as at zero',()=>{
  const view=projection([site(179.9),site(-179.9)],402,false);
  const local=projection([site(-.1),site(.1)],402,false);
  assert.ok(view.east-view.west<.4);
  assert.equal(view.bar.text,'5 km');
  assert.ok(Math.abs(view.bar.length-local.bar.length)<1e-6);
  assert.ok(Math.abs(view.dots[1].x-332)<1e-6);
  assert.equal(projection([site(179.9),site(-179.9)],402,true).bar.text,'5 mi');
  const keys:string[]=[];
  shoreline(view,()=>new Proxy({}, {get(_,key){keys.push(String(key));return '';}}),()=>assert.fail());
  assert.ok(keys.includes('-34,-360') && keys.includes('-35,359'));
});

test('signed deltas, multibyte coordinates and new rings',()=>{
  const points:unknown[]=[];
  decode('E_A?@CA@A??',(...args)=>points.push(args));
  assert.deepEqual(points,[[32,0,true],[31,2,false],[32,1,false],[0,0,true]]);
});

test('picked name wins, every label clears other labels, dots, land and scale',()=>{
  const view=projection(Array.from({length:15},(_,i)=>site(i/100)),402,false);
  const picked=view.dots[8];
  const land=[[{x:0,y:0},{x:110,y:0},{x:110,y:326},{x:0,y:326}]];
  const names=labels(view,land,picked.id,()=>({width:44,size:14}));
  assert.equal(names[0].id,picked.id);
  for(const a of names){
    assert.ok(a.left>=110 && a.right<=392 && a.bottom<282);
    for(const b of names) if(a!==b) assert.ok(a.right<=b.left || a.left>=b.right || a.top>=b.bottom || a.bottom<=b.top);
    for(const d of view.dots) assert.ok(a.right<=d.x-9 || a.left>=d.x+9 || a.top>=d.y+9 || a.bottom<=d.y-9);
  }
  assert.equal(nearest(view.dots,picked.x-1,picked.y),picked.id);
  assert.equal(nearest(view.dots,0,0),undefined);
});

test('a lone site stays centered with three kilometres across the map',()=>{
  const view=projection([site(158.080709)],402,false);
  assert.ok(Math.abs(view.dots[0].x-201)<1e-6);
  assert.equal(view.bar.text,'0.5 km');
  assert.equal(view.bar.length,67);
});

test('a lake leaves room for text unless an island is in the way',()=>{
  const view=projection([site(0)],402,false);
  const rect=(left:number,right:number,top:number,bottom:number)=>[
    {x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
  const rings=[rect(0,402,0,326),rect(210,270,148,172)];
  const measure=()=>({width:44,size:14});
  assert.equal(labels(view,rings,undefined,measure).length,1);
  rings.push(rect(220,222,154,156));
  assert.equal(labels(view,rings,undefined,measure).length,0);
});

test('nearly coincident sites each draw once, picked last',()=>{
  const view=projection([site(0),site(.00001),site(.00002)],402,false);
  assert.deepEqual(markers(view,'0'),[view.dots[1],view.dots[2],view.dots[0]]);
});

test('Palau has fine cells even over open sea',()=>{
  const view=projection([{...site(134.2),latitude:7.314},{...site(134.25),latitude:6.97}],402,false);
  const coast=JSON.parse(readFileSync('src/map/coast.json','utf8'));
  assert.ok(shoreline(view,()=>coast,()=>assert.fail()).length>20);
});

test('world columns wrap even west of -540 degrees',()=>{
  const north={...site(-175),latitude:85};
  const view=projection([...Array(20).fill(north),{...site(-175),latitude:-10}],402,false);
  assert.ok(view.west < -540);
  const world=JSON.parse(readFileSync('src/map/world.json','utf8'));
  assert.ok(shoreline(view,()=>assert.fail(),()=>world).length);
});
