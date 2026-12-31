// Index towns and province boundaries by degree. Use the same country across borders.
export function nearby(towns,provinces){
 const cells=new Map()
 function add(x,y,data){
  const cell=Math.floor(y)*1000+Math.floor(x)
  if(!cells.has(cell))cells.set(cell,[])
  cells.get(cell).push(data)
 }
 for(const [t,c,x,y,pop] of towns)add(x,y,[x,y,c,t,false,pop])
 for(const {properties:p,geometry:g} of provinces.features){
  for(const [ring] of g.type==='Polygon'?[g.coordinates]:g.coordinates){
   let last
   for(const [x,y] of ring){
    if(last&&Math.hypot(x-last[0],y-last[1])<.025)continue
    last=[x,y]
    add(x,y,[x,y,p.iso_a2,p.name_en||p.name,true])
   }
  }
 }
 return (s,c)=>{
  const x=s.longitude,y=s.latitude,cos=Math.cos(y*Math.PI/180)
  const found=[]
  for(let i=-2;i<=2;i++)for(let j=-1;j<=1;j++){
   for(const [a,b,cc,t,province,pop] of cells.get((Math.floor(y)+j)*1000+Math.floor(x)+i)||[]){
    if(cc!==c||!t)continue
    const d=Math.hypot((a-x)*cos,b-y)*111
    if(d<=40)found.push([d,t,province,pop])
   }
  }
  found.sort((a,b)=>a[0]-b[0])
  const local=[...new Set(found.filter(f=>!f[2]).map(f=>f[1]))].slice(0,3)
  s.city=found.find(([d,t,,pop])=>d<=20&&pop>=100000&&local.includes(t))?.[1]
  const province=found.find(f=>f[2])?.[1]
  const all=[...new Set([s.area,...s.places,...local,province].filter(t=>t&&t!==s.country))]
  s.area=all.shift()||null
  s.places=all
 }
}
