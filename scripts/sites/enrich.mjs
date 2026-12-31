import {readFileSync} from 'node:fs'
const load=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)))
const regions=load('areas.json')
export function enrich(s){
 const {latitude:y,longitude:x}=s
 for(const [area,w,south,e,n,c,...more] of regions){
  if(x<w||x>e||y<south||y>n)continue
  s.country=c
  if(area!==c)[s.area,s.places]=[area,[...new Set([s.area,...more].filter(p=>p&&p!==area&&p!==c))]]
  else s.places=more
  break
 }
}
export function extras(sites){
 for(const [name,country,area,latitude,longitude,,...aliases] of load('extra.json')){
  const existing=sites.find(s=>s.country===country&&
   (aliases.includes(s.name)||s.name===name&&s.area===area))
  if(existing){
   existing.aliases.push(existing.name,...aliases)
   existing.name=name
   if(existing.area)existing.places.push(existing.area)
   existing.area=area
   existing.preferred=true
   continue
  }
  const places=({"Padang Bai":["Padang Bay","Bali"],"Truk Lagoon":["Chuuk"],Sipadan:["Sabah","Borneo"],"Nusa Penida":["Bali"],"Similan Islands":["Similans"],Komodo:["Flores"]})[area]||[]
  sites.push({id:'extra:'+country+':'+name,name,country,area,latitude,longitude,aliases,places})
 }
}
export function finish(s){
 const all=new Set([s.area,...s.places].filter(p=>p&&p!==s.country))
 const region=regions.find(([a,w,b,e,n,c])=>c===s.country&&a!==c&&s.longitude>=w&&s.longitude<=e&&s.latitude>=b&&s.latitude<=n)
 if(!s.preferred&&!s.id.startsWith("extra:")&&s.latitude!==null)s.area=region?.[0]||[...all].find(p=>/ (Island(s)?|Atoll|National Park|Marine Park|Lagoon)$/i.test(p))||s.city||null
 for(const p of [...all,s.name]){
  for(const [a,b] of [['Ko ','Koh '],['Chuuk','Truk'],['Sharm El Sheikh','Sharm el-Sheikh']]){
   if(p.startsWith(a))all.add(p.replace(a,b))
   if(p.startsWith(b))all.add(p.replace(b,a))
  }
 }
 if(s.area===s.country)s.area=null
 delete s.preferred
 delete s.city
 all.delete(s.area)
 s.places=[...all]
 const title=n=>/[a-z]/.test(n)&&!/[A-Z]/.test(n)?n.replace(/(^|\s)\p{Ll}/gu,c=>c.toUpperCase()):n
 s.name=title(s.name)
 const seen=new Set([s.name.toLowerCase()])
 s.aliases=s.aliases.filter(n=>{
  const k=n.toLowerCase()
  if(seen.has(k))return false
  seen.add(k)
  return true
 })
}
