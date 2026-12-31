export type Site = { id:string; name:string; latitude:number; longitude:number; count:number };
type Point = { x:number; y:number };
type Layer = Record<string,string>;
export const height = 326;

export function projection(sites:Site[], width:number, feet:boolean) {
  // Cut the globe in the largest empty gap between sites.
  const longs = sites.map(s=>s.longitude).sort((a,b)=>a-b);
  let start=longs[0], gap=360-(longs.at(-1)!-start);
  for(let i=1;i<longs.length;i++) {
    if(longs[i]-longs[i-1]>gap) {
      gap=longs[i]-longs[i-1];
      start=longs[i];
    }
  }
  const lat=sites.map(s=>s.latitude);
  const north=Math.max(...lat), south=Math.min(...lat);
  const k=Math.max(.01,Math.cos(lat.reduce((a,b)=>a+b)/lat.length*Math.PI/180));
  const scale=Math.min((width-140)/((360-gap)*k), (height-94)/(north-south),width*111.2/3);
  const west=start+(360-gap)/2-width/(2*k*scale);
  const top=(north+south)/2+(height-6)/(2*scale);
  function point(lon:number,latitude:number) {
    return {x:(lon-west)*k*scale,y:(top-latitude)*scale};
  }
  const dots=sites.map(s=>({...s,...point(s.longitude<start?s.longitude+360:s.longitude,s.latitude)}));
  const unit=scale/111.2*(feet?1.609344:1);
  const base=10**Math.floor(Math.log10(46/unit));
  const distance=Number(([1,2,5,10].find(n=>n*base*unit>=46)!*base).toPrecision(3));
  const bar={length:distance*unit,text:distance+(feet?' mi':' km')};
  return {dots,bar,width,point,west,top,east:west+width/(scale*k),bottom:top-height/scale};
}

export function decode(cell:string, draw:(x:number,y:number,first:boolean)=>void) {
  let i=0;
  function read(){
    let value=0,shift=0,c;
    do {
      c=cell.charCodeAt(i++)-63;
      value|=(c&31)<<shift;
      shift+=5;
    } while(c>=32);
    return value&1 ? ~(value>>1) : value>>1;
  }
  while(i<cell.length) {
    const size=read();
    let x=0,y=0;
    for(let j=0;j<size;j++) draw(x+=read(),y+=read(),j===0);
  }
}

type MapView=ReturnType<typeof projection>;
export function shoreline(view:MapView, fine:()=>Layer, world:()=>Layer) {
  const {west,east,top,bottom,point}=view;
  function cells(size:number, layer:Layer) {
    const rings:Point[][]=[];
    const columns=360/size;
    for(let y=Math.floor(Math.max(-90,bottom)/size);y<Math.min(90,top)/size;y++){
      for(let x=Math.floor(west/size);x<east/size;x++){
        const col=((x+columns/2)%columns+columns)%columns-columns/2;
        const cell=layer[y+','+col];
        if(cell==null) return;
        const precision=size===10?500:10000;
        decode(cell,(dx,dy,first)=>{
          if(first) rings.push([]);
          rings[rings.length-1].push(point(x*size+dx/precision,y*size+dy/precision));
        });
      }
    }
    return rings;
  }
  if(east-west<=2) {
    const rings=cells(.5,fine());
    if(rings) return rings;
  }
  return cells(10,world())!;
}

type Box={left:number;right:number;top:number;bottom:number};
function overlaps(a:Box,b:Box) {
  return a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
}

function bounds(ring:Point[]) {
  let top=Infinity,bottom=-Infinity,right=-Infinity;
  for(const {x,y} of ring){
    top=Math.min(top,y);
    bottom=Math.max(bottom,y);
    right=Math.max(right,x);
  }
  return {ring,top,bottom,right};
}

// Even-odd parity handles lakes and their islands. Reject crossing segments too,
// including small islands completely inside a label.
function touchesLand(box:Box,rings:ReturnType<typeof bounds>[]) {
  let inside=false;
  for(const {ring,top,bottom,right} of rings){
    // The parity ray extends right from the top-left corner.
    if(bottom<box.top || top>box.bottom || right<box.left) continue;
    let a=ring[ring.length-1];
    for(const b of ring){
      if((a.y>box.top)!==(b.y>box.top) && box.left<a.x+(b.x-a.x)*(box.top-a.y)/(b.y-a.y)) inside=!inside;
      if(Math.min(a.x,b.x)<box.right && Math.max(a.x,b.x)>box.left &&
        Math.min(a.y,b.y)<box.bottom && Math.max(a.y,b.y)>box.top) {
        const slope=(b.x-a.x)/(b.y-a.y);
        if(a.y===b.y) return true;
        const lo=Math.max(box.top,Math.min(a.y,b.y)), hi=Math.min(box.bottom,Math.max(a.y,b.y));
        const x1=a.x+(lo-a.y)*slope, x2=a.x+(hi-a.y)*slope;
        if(Math.min(x1,x2)<box.right && Math.max(x1,x2)>box.left) return true;
      }
      a=b;
    }
  }
  return inside;
}

export function labels(view:MapView,rings:Point[][],picked:string|undefined,
  measure:(text:string,selected:boolean)=>{width:number;size:number}) {
  const land=rings.map(bounds);
  const boxes:Box[]=view.dots.map(({x,y,id})=>{
    const r=id===picked?11:9;
    return {left:x-r,right:x+r,top:y-r,bottom:y+r};
  });
  boxes.push({left:16,right:36+view.bar.length+measure(view.bar.text,false).width,top:height-44,bottom:height});
  const result=[];
  for(const {id,x,y,name,count} of [...view.dots].sort((a,b)=>Number(b.id===picked)-Number(a.id===picked)||a.y-b.y)){
    const selected=id===picked,g=selected?14:12;
    const text=name+(count>1?' ×'+count:'');
    const {width:w,size}=measure(text,selected);
    const left=x-g-w,right=x+g;
    for(const [l,baseline] of [[right,y+5],[left,y+5],[left,y-9],[right,y-9],[left,y+19],[right,y+19],
      [x-w/2,y-g-3],[x-w/2,y+g+size]]){
      const box={left:l,right:l+w,top:baseline-size+1,bottom:baseline+4};
      if(l<10||box.right>view.width-10||box.top<8||box.bottom>height-6||
        boxes.some(b=>overlaps(b,box))||touchesLand(box,land)) continue;
      boxes.push(box);
      result.push({...box,baseline,text,selected,id});
      break;
    }
  }
  return result;
}

export function nearest(dots:(Site & Point)[],x:number,y:number) {
  let best=22, id;
  for(const dot of dots){
    const distance=Math.hypot(dot.x-x,dot.y-y);
    if(distance<=best){best=distance;id=dot.id;}
  }
  return id;
}

export function markers({dots}:MapView,picked?:string) {
  const active=dots.find(d=>d.id===picked);
  return active ? [...dots.filter(d=>d!==active),active] : dots;
}
