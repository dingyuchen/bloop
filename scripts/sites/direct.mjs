export const position=point=>point.map(n=>n.toFixed(5)).join()
export function osmRows(elements){
 const blocked=new Set(), rows=[]
 for(const {type,id,tags:t,center,lon,lat} of elements){
  const point=center?[center.lon,center.lat]:[lon,lat]
  const names=[t['name:en'],t.name,t.int_name,t.alt_name].filter(Boolean).flatMap(n=>n.split(';'))
  if(t.shop||t.office||t.club||t.amenity||t.phone||t['contact:phone']||t.opening_hours||
    /hotel|hostel|guest_house|camp_site|apartment|resort|motel/.test(t.tourism)||
    t['scuba_diving:divespot']==='no'||t.leisure==='sports_centre'||t.building==='commercial'){
   blocked.add('osm:'+type+'/'+id)
   blocked.add(position(point))
   continue
  }
  if(names.length)rows.push(['osm',type+'/'+id,names[0],point,names.slice(1)])
 }
 return {blocked,rows}
}

export function wikiRows(bindings){
 const rows=[]
 for(const group of Object.values(Object.groupBy(bindings,x=>x.i.value))){
  const {i,iLabel,c,countryLabel,adminLabel,aliases}=group[0]
  const label=iLabel.value
  const name=label.split('/').pop().replace(/^(?:Site de plongée |Diving (?:the )?)/i,'').replace(/(?<!\(.*)\)$/,'')
  if(/^Diving /i.test(label)&&!label.includes("/"))continue
  if(/^Q\d+$|^Dive sites|^Sites de plongée|^Plonger|^in |slipway|heritage trail/i.test(name)||/^diving in/i.test(label))continue
  const point=c?c.value.slice(6,-1).split(' ').map(Number):[null,null]
  const country=countryLabel?.value
  if(!c&&(!country||!label.includes('/')))continue
  const area=label.match(/^(?:Diving (?:the )?|Sites de plongée au )([^/]+)\//)?.[1].split(' (')[0]||adminLabel?.value
  rows.push(['wd',i.value.split('/').pop(),name,point,aliases?.value.split('|'),null,area?area+', '+country:'',country])
 }
 return rows
}
