import { Canvas, Circle, Path } from '@shopify/react-native-skia';
import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ComputerDive } from '../../modules/dive-computer';
import { WaterSurface } from '../effects';
import { colors } from '../theme';
import { trace } from './Preview';
import { adjustment, spokenTime, ceilingSeries, channels, grid, markers, noStop, reader, reduce, shape } from './profile.ts';

function prepare(dive:ComputerDive,width:number,scale:number) {
  const profile=dive.recordings[0].profile!;
  const depth=profile.depth!;
  const data=shape(depth,width*scale);
  const ceiling=ceilingSeries(profile);
  const readings=channels(profile,data.end,width*scale,dive.cylinders);
  const steps=ceiling && reduce(ceiling,data.end,width*scale);
  const band=steps?.flatMap((p,i)=>[p,{time:steps[i+1]?.time??data.end,value:p.value}]);
  return {...data,...markers(profile,dive.cylinders),depth:reader(depth),
    ceiling:ceiling && reader(ceiling),band,readings,
    channels:readings.filter(c=>c.lines.length)};
}

type Data=ReturnType<typeof prepare>;
type Chart={data:Data; channel:Data['channels'][number]|undefined; feet:boolean; height:number; width:number; bottom:number};
const axis={position:'absolute',fontSize:12,lineHeight:16,color:'#d3e9f1'} as const;
const aqua='#7fd3e2';
const surface=5;

function geometry({data,channel,width,height,bottom}:Chart) {
  const right=width-66;
  const base=height-bottom-28;
  const pills=base-148;
  const range=Math.max(20,(channel?pills-76:base-28));
  const x=(time:number)=>time/data.end*right;
  const y=(cm:number)=>surface+cm/Math.max(1,data.peak.value)*range;
  const lower=(v:number)=>base-96+64*(channel && channel.max!==channel.min?(channel.max-v)/(channel.max-channel.min):0.5);
  return {base,pills,x,y,lower,right};
}

const Background=memo(function Background(props:Chart) {
  const {data,channel,feet,width}=props;
  const {base,pills,x,y,lower,right}=geometry(props);
  const level=useSharedValue(surface);
  const time=useSharedValue(0);
  const amplitude=useSharedValue(0.4);
  const ticks=grid(data.peak.value,feet).filter((n,i,all)=>
    i%Math.max(1,Math.ceil(22*all.length/(y(data.peak.value)-surface || 1)))===0);
  const unit=feet?' ft':' m';
  const locations=ticks.map(n=>y(n*(feet?30.48:100)));
  const seconds=data.end<60000;
  const interval=seconds?1000:60000;
  const duration=data.end/interval;
  const {fontScale}=useWindowDimensions();
  const [sizes,setSizes]=useState<Record<string,number>>({});
  const step=[1,2,5,10,15,20,30,60,120,240].find(n=>right*n/duration>=64*Math.min(1.15,fontScale)) ?? Math.ceil(duration/3);
  const labels=[...data.labels];
  const band=data.band;
  const highest=band?.reduce((a,b)=>a.value>=b.value?a:b,{time:0,value:0});
  if (highest?.value) labels.unshift({time:highest.time,label:'Ceiling'});
  const marker={color:'white',fontSize:13,fontWeight:'600'} as const;
  const boxes=locations.map(top=>({left:width-65,right:width,top:top-22}));
  return <View pointerEvents="none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
    <WaterSurface waterLevel={level} time={time} amplitude={amplitude}/>
    {ticks.map((n,i)=><View key={n} style={{position:'absolute',top:locations[i],width,height:1,backgroundColor:'#ffffff29'}}>
      <Text maxFontSizeMultiplier={1.15} style={[axis,{top:-19,right:12}]}>{n}{unit}</Text>
    </View>)}
    <Canvas style={StyleSheet.absoluteFill} colorSpace="srgb">
      <Path path={trace(data.points,x,y,true)} color="#ffffff1c"/>
      {!!highest?.value && band && <Path path={trace(band,x,y,true)} color="#07364f99"/>}
      <Path path={trace(data.points,x,y)} color="white" style="stroke" strokeJoin="round" strokeWidth={2.5}/>
      {data.warnings.filter(w=>w.time<=data.end).map((w,i)=><Circle key={i} cx={x(w.time)}
        cy={y(data.depth(w.time)??0)} r={4} color="#ffbe6c"/>)}
      {channel?.lines.map((l,i)=><Path key={i} path={trace(l.points,x,lower)} color={i%2?'white':aqua}
        style="stroke" strokeJoin="round" strokeWidth={2}/>)}
    </Canvas>
    {[...new Set(labels.map(l=>l.label))].map(label=><Text key={label} maxFontSizeMultiplier={1.15}
      style={[axis,marker,{left:0,opacity:0}]} onLayout={e=>{
        const {width,height}=e.nativeEvent.layout;
        const size=height>20?Infinity:Math.ceil(width)+1;
        setSizes(old=>old[label]===size?old:{...old,[label]:size});
      }}>{label}</Text>)}
    {labels.map(({time,label},i)=>{
      if (time>data.end) return null;
      const size=sizes[label];
      if (!size || size>width-12) return null;
      const top=y((label==='Ceiling'?data.ceiling:data.depth)?.(time)??0)+9;
      if (top+20>(channel?pills:base)) return null;
      const left=[x(time),x(time)-size].map(l=>Math.max(6,Math.min(width-size-6,l)))
        .find(l=>!boxes.some(b=>Math.abs(b.top-top)<22 && b.left<l+size+4 && b.right+4>l));
      if (left==null) return null;
      boxes.push({left,right:left+size,top});
      return <Text key={i} maxFontSizeMultiplier={1.15} style={[axis,marker,{left,top,width:size}]}>{label}</Text>;
    })}
    {channel && [...new Set([channel.max,channel.min])].map(v=><Text key={v} maxFontSizeMultiplier={1.1}
      numberOfLines={1} adjustsFontSizeToFit style={[axis,{top:lower(v)-8,right:12,width:52,textAlign:'right'}]}>{channel.format(v)}</Text>)}
    {Array.from({length:1+Math.floor(duration/step)},(_,i)=><Text key={i} maxFontSizeMultiplier={1.15}
      style={[axis,{top:base+15,left:i?x(i*step*interval)-24:12,width:48,textAlign:i?'center':'left'}]}>{i?i*step:seconds?'0 s':'0 min'}</Text>)}
  </View>;
});

const small={color:colors.muted,fontSize:12,lineHeight:16};
const valueStyle={color:colors.ink,fontWeight:'600',fontSize:20,lineHeight:26,letterSpacing:-0.3} as const;

export function Plot({dive,feet}:{dive:ComputerDive;feet:boolean}) {
  const {width,scale}=useWindowDimensions();
  const {bottom}=useSafeAreaInsets();
  const data=useMemo(()=>prepare(dive,width-66,scale),[dive,width,scale]);
  const [height,setHeight]=useState(0);
  const [time,setTime]=useState(data.peak.time);
  const [selected,select]=useState(Math.max(0,data.channels.findIndex(c=>c.name==='Tank')));
  const channel=data.channels[selected];
  const chart={data,channel,feet,width,height,bottom};
  const {base,pills,x,y,lower,right}=geometry(chart);
  const seconds=Math.floor(time/1000);
  const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  const depth=data.depth(time);
  const unit=feet?'ft':'m';
  const number=depth==null?'—':(depth/(feet?30.48:100)).toFixed(1);
  const readings=data.readings.map(c=>{
    const v=c.read(time);
    return c.name==='No-stop'?noStop(v,data.ceiling?.(time),feet):v==null?'—':c.format(v);
  });
  const warning=data.warnings.find(w=>Math.abs(x(w.time)-x(time))<=4)?.label;
  const current=channel?.read(time);
  const move=(t:number)=>setTime(Math.max(0,Math.min(data.end,t)));
  return <>
    <View style={{paddingHorizontal:24}}>
      <View style={{flexDirection:'row',alignItems:'flex-end',gap:8}}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit
          style={{flex:1,fontSize:60,lineHeight:62,fontWeight:'700',letterSpacing:-1.8,color:colors.ink,paddingTop:10}}>
          {number}<Text style={{fontSize:27,letterSpacing:-0.3}}> {unit}</Text>
        </Text>
        <View style={{alignItems:'flex-end'}}>
          <Text maxFontSizeMultiplier={1.3} style={small}>Time</Text>
          <Text maxFontSizeMultiplier={1.3} style={[valueStyle,{fontSize:23,lineHeight:29,fontVariant:['tabular-nums']}]}>{clock}</Text>
        </View>
      </View>
      {!!data.readings.length && <View style={{flexDirection:'row',gap:8,marginTop:6}}>
        {data.readings.map((c,i)=><View key={c.name} style={{flex:1}}>
          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit style={small}>{c.name}</Text>
          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit style={valueStyle}>{readings[i]}</Text>
        </View>)}
      </View>}
      <View style={{height:37,justifyContent:'center'}}>
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{color:colors.danger}}>{warning}</Text>
      </View>
    </View>
    <View style={{flex:1}} onLayout={e=>setHeight(e.nativeEvent.layout.height)}>
      {height>0 && <>
        <Background {...chart}/>
        <View pointerEvents="none" style={{position:'absolute',left:x(time)-0.75,top:3,width:1.5,height:base-3,backgroundColor:'#ffffff8c'}}/>
        {depth!=null && <View pointerEvents="none" style={{position:'absolute',top:y(depth)-10,left:x(time)-10,width:20,height:20,
          borderRadius:10,backgroundColor:'white',borderWidth:3,borderColor:'#0b5877'}}/>}
        {current!=null && <View pointerEvents="none" style={{position:'absolute',top:lower(current)-6.75,left:x(time)-6.75,
          width:13.5,height:13.5,borderRadius:7,backgroundColor:aqua,borderWidth:2.5,borderColor:'#083f5a'}}/>}
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="adjustable"
          accessibilityLabel={`Dive profile, maximum depth ${+(data.peak.value/(feet?30.48:100)).toFixed(1)} ${unit}, ${spokenTime(data.end)}`}
          accessibilityValue={{text:[spokenTime(time),number+' '+unit,
            ...data.readings.map((c,i)=>c.name+' '+readings[i]),warning].filter(Boolean).join(', ')}}
          accessibilityActions={[{name:'increment'},{name:'decrement'}]}
          onAccessibilityAction={e=>move(time+(e.nativeEvent.actionName==='increment'?1:-1)*adjustment(data.end))}
          onStartShouldSetResponder={()=>true}
          onResponderGrant={e=>move(e.nativeEvent.locationX/right*data.end)}
          onResponderMove={e=>move(e.nativeEvent.locationX/right*data.end)}/>
        {data.channels.length>1 && <View pointerEvents="box-none" style={{position:'absolute',top:pills,left:12,right:12,flexDirection:'row'}}>
          {data.channels.map((c,i)=><Pressable key={c.name} accessibilityRole="button" accessibilityState={{selected:i===selected}}
            style={{minHeight:44,minWidth:44,flexShrink:1,justifyContent:'center'}} onPress={()=>select(i)}>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit
              style={{fontWeight:'600',fontSize:15,lineHeight:18,paddingHorizontal:width<370?9:14,paddingVertical:9,borderRadius:19,
                overflow:'hidden',backgroundColor:i===selected?'white':'transparent',color:i===selected?colors.ink:'#c4e0ea'}}>{c.name}</Text>
          </Pressable>)}
        </View>}
      </>}
    </View>
  </>;
}
