// Run with node src/map/coverage.mjs from the project root.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, projection, shoreline } from './layout.ts';

const load=file=>JSON.parse(readFileSync('src/'+file+'.json'));
const sites=load('sites/sites').filter(s=>s.latitude!=null && s.longitude!=null);
let vertices=0, max=0, heaviest;
// Count vertices once per cell while using shoreline's actual coverage decisions.
function layer(file) {
  const counts=new Map();
  return new Proxy(load(file),{get(data,key){
    if(data[key]==null) return;
    if(!counts.has(key)){
      let n=0;
      decode(data[key],()=>n++);
      counts.set(key,n);
    }
    vertices+=counts.get(key);
    return '';
  }});
}
const fine=layer('map/coast'), world=layer('map/world');
const totals={};
for(const site of sites){
  const k=Math.cos(site.latitude*Math.PI/180);
  const near=sites.filter(s=>s!==site).map(s=>{
    const dx=Math.abs(s.longitude-site.longitude);
    return {s,d:(k*Math.min(dx,360-dx))**2+(s.latitude-site.latitude)**2};
  }).sort((a,b)=>a.d-b.d).slice(0,7).map(p=>p.s);
  for(let n=1;n<=8;n++) for(const width of [320,402,440]){
    const group=[site,...near.slice(0,n-1)];
    const view=projection(group,width,false);
    vertices=0;
    let used='fine';
    shoreline(view,()=>fine,()=>{used='world';return world;});
    assert.equal(used,view.east-view.west<=2?'fine':'world',site.id);
    const row=totals[width+' x '+n]??={fine:0,world:0};
    row[used]++;
    if(vertices>max){
      max=vertices;
      heaviest={width,used,vertices,ids:group.map(s=>s.id)};
    }
  }
}
console.table(totals);
console.log(JSON.stringify(heaviest));
