import { Canvas, LinearGradient, Path, Skia, vec } from '@shopify/react-native-skia';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { Dive } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft';
import { loadDepth } from '../storage';
import { shown } from '../storage/row';
import { colors } from '../theme';
import { preview, type shape, type Point } from './profile.ts';

export function trace(points:Point[],x:(time:number)=>number,y:(value:number)=>number,fill=false) {
  const path=Skia.PathBuilder.Make();
  const first=points[0];
  path.moveTo(x(first.time),fill?y(0):y(first.value));
  for (const p of points) path.lineTo(x(p.time),y(p.value));
  if (fill) path.lineTo(x(points[points.length-1].time),y(0)).close();
  return path.detach();
}

type PreviewData=ReturnType<typeof shape> | null;

export function Preview({dive,disabled}:{dive:Dive;disabled:boolean}) {
  const {width,scale,fontScale}=useWindowDimensions();
  const key=dive.computer;
  const [loaded,setLoaded]=useState<{key:object;data:PreviewData}>();
  useEffect(()=>{
    if (!key) return;
    let live=true;
    preview(key,(width-48)*scale,()=>loadDepth(dive.id)).then(data=>{
      if (live) setLoaded({key,data});
    }).catch(()=>{});
    return ()=>{live=false;};
  },[key,dive.id,width,scale]);
  const data=loaded && loaded.key===key && loaded.data;
  const path=useMemo(()=>data && trace(data.points,t=>24+t/data.end*(width-48),
    d=>8+98*d/Math.max(1,data.peak.value),true),[data,width]);
  if (!data || !path) return null;
  const fields=shown(dive);
  const depth=formatField('maxDepth',fields.maxDepth ?? {value:data.peak.value/100,unit:'meters'});
  const duration=formatField('durationMinutes',fields.durationMinutes ?? Math.round(data.end/60000));
  const center=24+data.peak.time/data.end*(width-48);
  const extra=Math.max(0,Math.min(fontScale,1.3)-1);
  const label={fontSize:12,color:colors.muted,lineHeight:16};
  return <Pressable accessibilityRole="button" accessibilityLabel={`Dive profile, maximum depth ${depth}, dive time ${duration}`}
    disabled={disabled} onPress={()=>router.push({pathname:'/profile/[id]',params:{id:dive.id}})}
    style={{marginHorizontal:-24,marginTop:-9+extra*12,height:126+extra*16}}>
    <Canvas pointerEvents="none" colorSpace="srgb" style={{height:108}}>
      <Path path={path}><LinearGradient start={vec(0,8)} end={vec(0,106)} colors={['#7fc4d4',colors.water]}/></Path>
    </Canvas>
    <View style={{position:'absolute',top:7.5,height:1,width,backgroundColor:colors.line}}/>
    <Text maxFontSizeMultiplier={1.3} style={[label,{position:'absolute',top:114,width:88,textAlign:'center',
      left:Math.max(0,Math.min(width-195,center-44))}]}>{depth}</Text>
    <Text maxFontSizeMultiplier={1.3} style={[label,{position:'absolute',top:114,right:24}]}>{duration}</Text>
  </Pressable>;
}
