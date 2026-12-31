import { Canvas, Circle, matchFont, Path, Skia, Text } from '@shopify/react-native-skia';
import { Fragment, useMemo } from 'react';
import { Pressable, useWindowDimensions } from 'react-native';
import { colors } from '../theme';
import { height, labels, markers, nearest, projection, shoreline, type Site } from './layout.ts';

export function TripMap({sites, feet, picked, pick}: {
  sites:Site[]; feet:boolean; picked?:string; pick(id:string):void;
}) {
  const {width,fontScale}=useWindowDimensions();
  const {view,rings,land}=useMemo(()=>{
    const view=projection(sites,width,feet);
    const rings=shoreline(view,()=>require('./coast.json'),()=>require('./world.json'));
    const path=Skia.PathBuilder.Make();
    for(const ring of rings) path.addPoly(ring,true);
    return {view,rings,land:path.detach()};
  },[sites,width,feet]);
  const scale=Math.min(fontScale,1.35);
  const normal=useMemo(()=>matchFont({fontSize:14*scale,fontWeight:'600'}),[scale]);
  const bold=useMemo(()=>matchFont({fontSize:16*scale,fontWeight:'700'}),[scale]);
  const names=useMemo(()=>labels(view,rings,picked,(text,selected)=>{
    const font=selected?bold:normal;
    return {size:font.getSize(),width:font.measureText(text).width+2};
  }),[view,rings,picked,normal,bold]);
  const end=24+view.bar.length;
  const barPath='M24 300v5H'+end+'v-5';
  return <Pressable accessibilityRole="image" accessibilityLabel={'Map, '+sites.length+(sites.length===1?' site':' sites')}
    style={{height,backgroundColor:'#11698a'}}
    onPress={({nativeEvent:e})=>{
      const id=nearest(view.dots,e.locationX,e.locationY);
      if(id) pick(id);
    }}>
    <Canvas pointerEvents="none" style={{flex:1}}>
      <Path path={land} fillType="evenOdd" color="#e4eef4"/>
      {names.map(n=><Text key={n.id} text={n.text} x={n.left} y={n.baseline}
        color="white" font={n.selected?bold:normal}/>)}
      {markers(view,picked).map(({id,x,y})=>{
        const r=id===picked?8:5.5;
        return <Fragment key={id}>
          <Circle cx={x} cy={y} r={r} color="white"/>
          <Circle cx={x} cy={y} r={r} color={colors.ink} style="stroke" strokeWidth={2.5}/>
        </Fragment>;
      })}
      <Path path={barPath} style="stroke" strokeWidth={4} color="#11698a"/>
      <Text text={view.bar.text} font={normal} style="stroke" strokeWidth={3} color="#11698a" x={end+8} y={306}/>
      <Path path={barPath} style="stroke" strokeWidth={1.5} color="white"/>
      <Text text={view.bar.text} font={normal} color="white" x={end+8} y={306}/>
    </Canvas>
  </Pressable>;
}
