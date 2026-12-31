import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {enrich,extras,finish} from './sites/enrich.mjs'
import {nearby} from './sites/nearby.mjs'
const [earth,city,ne,commons,zip,wd,cities,provinces,osm]=process.argv.slice(2)
const read=f=>JSON.parse(readFileSync(f))
const countries=new Intl.DisplayNames('en',{type:'region'})
import {osmRows,wikiRows,position} from './sites/direct.mjs'
const direct=osmRows(read(osm).elements)
const rows=[],towns=read(city).towns
console.log('Earth raw',read(earth).features.length)
for(const {properties:p,geometry:g} of read(earth).features){
 if(!p.sources.some(s=>direct.blocked.has(s))&&p.sources.some(s=>/^(osm|wikidata):/.test(s))) rows.push(['earth',p.id,p.name,g.coordinates,p.aliases,p.country])
}
rows.push(...wikiRows(read(wd).results.bindings),...direct.rows)
for(const line of execFileSync('python3',['-I','scripts/sites/read.py',commons,zip,cities],{encoding:'utf8',maxBuffer:12000000}).trim().split('\n')) {
 const [src,id,name,point,...rest]=JSON.parse(line)
 if(src==='town')towns.push([name,id,...point,...rest])
 else rows.push([src,id,name,point,...rest])
}
const originalTowns=read(city).towns

const addPlaces=nearby(towns,read(provinces))
const land=[]
for(const {geometry:g,properties:p} of read(ne).features){
 for(const [ring] of g.type==='Polygon'?[g.coordinates]:g.coordinates){
  const ys=ring.map(v=>v[1])
  land.push([Math.min(...ys),Math.max(...ys),ring,p.ADMIN,p.ISO_A2_EH])
 }
}
const key=s=>s.normalize('NFD').toLowerCase().replace(/\p{M}|\b(?:the|ss|uss|hms|mv|wreck of|wreck|wrack|dive site|slipway)\b|[^\p{L}\d]/gu,'')
const clean=s=>s.trim().replace(/^(?:dive site|divespot|dive spot|tauchplatz)\s*[:-]\s*/i,'').trim()
const junk=/^(?:dive ?site|divespot|buoy|entry|exit|unknown|no name|wreck|reef|pontoon|mooring|training platform|platform|pool|entry point|dive spot|scuba diving|test|start|access|entrance|parking|dive)\s*#?\d*$|\b(?:divers|diver|dives|diving|scuba|dive ?(?:shop|center|centre|club|school|base|resort)|club|hotel|resort|padi|ssi|school|academy|shop|swimming pool|tauch\w*(?:schule|basis|club)|plongée club|buceo|subacquea)\b/i
const spellings=read('scripts/sites/spellings.json')
const stats={}
const sites=[],counts={},byName=new Map()
for(let [src,id,n,[x,y],aliases=[],cc,location='',known] of rows){
 const stat=stats[src]??={input:0,kept:0,merged:0}
 stat.input++
 if(src==='fwc-artificial-reefs')continue
 let name=clean(n).replace(/\s+\(?dive ?site\)?$/i,'').replace(/^sites? de plongée (?:de |- )?/i,'').trim()
 if(/klub|stovyklavietė|gochness|ski area|дайв[- ]?центр|дайвинг|клуб|aquacity|potapljanje|campground|cb isub|trip start|homestay|plattform|platform|^cave$|^shipwreck$|einstieg|yachtclub|e\.v\.|seerestaurant|duikplatform|^plattform|twiske pavilion|ausstieg|snorkel|g\.m\.a\.p\.|piscine|nautilus-sub|subaquatiques|dalış|merkezi|snorkelling reef|scuba|divers|diveworld|dive4life|bludive|bluedive|divesport|\b(?:entry|exit|base|center|centre|pool|entrence)\b/i.test(name))continue
 if(src==='thermo'&&!/^Cenote (Dos Ojos|The Pit|Angelita|Carwash|Calavera|Dreamgate|Tajma Ha|El Eden|Chac Mool|Gran Cenote|Casa Cenote)$/i.test(name)&&/blue hole|cenote|cara blanca pool|hiking trail/i.test(name))continue
 if(/^(P31 - Patrol Boat|Dive Site and Shipwreck|Bamboo SeaSport|الإسم العربي ؟)$|\b(dive(?! park)|plongée|training|buoy|divecenter|divecentre|diveschool|diveshop)\b/i.test(name))continue
 const remote=x===null&&y===null&&known
 if(!remote&&(!Number.isFinite(x)||!Number.isFinite(y)||direct.blocked.has(position([x,y]))||direct.blocked.has('osm:'+id)))continue
 if(/watersport|wasser[s]port|sportpension|sportplatz|tecdiving|\w+diving\b|centro sub|maison du plongeur|segelclub|tauchsport|taucherhof|plongeurs|fosse à plonger|subacuáticas|duikteam|duikvereniging|nurkowe|strandbad|plongeoir|plongeon|medence|比賽池|跳水|浮潛|浮潜|sportcentrum|parque acuático|^tauchen$|^rest\.|restaurant|^\d+ bar$|diveclub|divebase|duikschool|tauchcenter|divepoint|^dive ?sites?$|^dive ?spots?$|^zona de|^snork|^plongée|^tauchplatz|^training|^scuba|^divespot|^diving|^submarinismo|^baptême|^tauchstelle/i.test(name))continue
 if(!/\p{L}/u.test(name)||junk.test(name)||!key(name))continue
 aliases=aliases.map(clean).filter(a=>a&&a!==name&&!junk.test(a))
 const cos=Math.cos(y*Math.PI/180)
 const dist=(a,b)=>((a-x)*cos)**2+(b-y)**2
 const original=[name,...aliases].find(n=>Object.hasOwn(spellings,n))
 if(original){
  aliases.push(name)
  name=spellings[original]
 }
 const keys=[name,...aliases].map(key).filter(Boolean)
 const region=location.includes(', ')?location.split(', ')[0]:null
 const match=remote?sites.find(s=>s.country===known&&keys.includes(key(s.name))):keys.flatMap(k=>byName.get(k)||[]).find(s=>s.longitude!==null&&dist(s.longitude,s.latitude)<0.001)||
  sites.find(s=>s.longitude!==null&&dist(s.longitude,s.latitude)<0.000009&&
   (key(s.name)+'reef'===key(name)||key(name)+'reef'===key(s.name)))
 stat.kept++
 if(match){
  stat.merged++
  if(/[a-z]/i.test(name)&&!/[a-z]/i.test(match.name))[name,match.name]=[match.name,name]
  for(const k of keys){
   if(!byName.has(k))byName.set(k,[])
   if(!byName.get(k).includes(match))byName.get(k).push(match)
  }
  if(region&&region!==match.country&&region!==match.area&&!match.places.includes(region)){
   if(match.area)match.places.push(region)
   else match.area=region
  }
  match.aliases=[...new Set([...match.aliases,name,...aliases])].filter(a=>a!==match.name)
  continue
 }
 let country=remote||/^[A-Z]{2}$/.test(cc)&&countries.of(cc),area=null,places=[]
 if(!country){
  let best=100
  for(const [lo,hi,ring,c,code] of land){
   if(y<lo-2||y>hi+2)continue
   let inside=false,prev=ring.at(-1)
   for(const [a,b] of ring){
    const [u,v]=prev
    if((b>y)!==(v>y)&&x<(u-a)*(y-b)/(v-b)+a)inside=!inside
    const d=dist(a,b)
    if(d<best){best=d;country=c;cc=code}
    prev=[a,b]
   }
   if(inside){country=c;cc=code;break}
  }
 }
 if(!country)continue
 if(country==="United States of America")country="United States"
 let best=.055
 for(const [t,c,a,b] of originalTowns){
  if(c!==cc)continue
  const d=dist(a,b)
  if(d<best){best=d;area=t}
 }
  if(x> -68.5&&x< -68.1&&y>12&&y<12.4)country="Bonaire"
 const site={id:src+':'+id,name,aliases:[...new Set(aliases)],country,area,places,latitude:y,longitude:x}
 if(!remote)enrich(site)
 if(region&&region!==site.country&&!site.area)site.area=region
 if(!remote)addPlaces(site,cc)
 sites.push(site)
 for(const k of keys){if(!byName.has(k))byName.set(k,[]);byName.get(k).push(site)}
 counts[src]=(counts[src]||0)+1
}
console.table(stats)
for(const s of sites){
 const atoll=s.places.find(t=>t.endsWith(" Atoll"))
 if(atoll&&s.country==="Maldives"){s.places=s.places.filter(t=>t!==atoll);if(s.area)s.places.push(s.area);s.area=atoll}
 if(s.country==="Micronesia")s.places.push("Federated States of Micronesia")
 if(s.country==="Marshall Islands")s.places.push("Marshalls")
}
const before=sites.length
extras(sites)
for(const site of sites)finish(site)
console.log(counts,sites.length-before,sites.length)
console.log(Object.entries(Object.groupBy(sites,s=>s.country)).map(([c,l])=>c+' '+l.length).sort((a,b)=>Number(b.split(' ').pop())-Number(a.split(' ').pop())).slice(0,20).join(', '))
const file='src/sites/sites.json'
writeFileSync(file+'.tmp',JSON.stringify(sites))
renameSync(file+'.tmp',file)
