import { Canvas, Group, Rect, RoundedRect } from '@shopify/react-native-skia';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { WaterSurface } from '../effects';
import { hours } from '../logbook/totals.ts';
import { type } from '../theme';
import { grid, pickedIndex, spoken } from './summary.ts';

const axis = {fontSize:type.label,color:'#d3e9f1',lineHeight:16} as const;
const surface = 8;
// The wave dips up to 1.86 pt, with another 3 pt of bright surface beneath it.
const inset = 5;

type Props = {bars:{name:string; minutes:number}[]; monthly:boolean};

export function Chart({bars,monthly}:Props) {
  const {width,fontScale} = useWindowDimensions();
  const max = Math.max(...bars.map(b=>b.minutes));
  const ticks = grid(max);
  const [selection,pick] = useState<{name:string; left:boolean}>();
  const picked = pickedIndex(bars,selection?.name);
  const bar = bars[picked];
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const labels = ticks.map(t=>max<60 ? t+' min' : hours(t));
  const gutter = 16+Math.ceil(Math.max(...labels.map(l=>l.length))*7*Math.min(fontScale,1.2));
  const plot = width-gutter;
  const step = Math.max((plot-20)/bars.length, monthly ? 0 : 28);
  const size = 20+step*bars.length;
  const offset = useRef(size-plot);
  const center = (i:number)=>(i+0.5)*step;
  const x = center(picked);
  const left = size>plot+0.5 && selection?.name===bar.name ? selection.left : x-(size-plot)>plot/2;
  const reduced = useReducedMotion();
  const time = useSharedValue(0);
  const amplitude = useSharedValue(0.3);
  const waterLevel = useSharedValue(surface);
  const progress = useSharedValue(reduced ? 1 : 0);
  const transform = useDerivedValue(()=>[{scaleY:progress.get()}]);
  useEffect(()=>{
    if (!reduced) progress.set(withTiming(1,{duration:260}));
  },[progress,reduced]);

  function choose(i:number) {
    if (!bars[i]?.minutes) return;
    pick({name:bars[i].name,left:center(i)-offset.current>plot/2});
  }
  function adjust(direction:number) {
    for (let i=picked+direction; bars[i]; i+=direction) {
      if (!bars[i].minutes) continue;
      const next = Math.min(size-plot,Math.max(0,center(i)-plot/2));
      scroll.current?.scrollTo({x:next,animated:false});
      offset.current = next;
      choose(i);
      break;
    }
  }

  const crowded = bars.some((b,i)=>b.minutes && (left ? x-center(i) : center(i)-x)>0 &&
    Math.abs(center(i)-x)<24+hours(bar.minutes).length*8*Math.min(fontScale,1.25));
  return <View style={{height:194,marginTop:34}}>
    <WaterSurface {...{time,amplitude,waterLevel}}/>
    <Canvas style={{position:'absolute',top:surface,width,height:130}} accessible={false}>
      {ticks.map((t,i)=><Rect key={t} x={0} y={128*(i+1)/ticks.length} width={width} height={1} color="white" opacity={0.16}/>)}
    </Canvas>
    <ScrollView horizontal ref={scroll} style={{marginLeft:gutter,overflow:'hidden'}} showsHorizontalScrollIndicator={false}
      scrollEnabled={size>plot+0.5} contentOffset={{x:size-plot,y:0}}
      onScroll={e=>{offset.current=e.nativeEvent.contentOffset.x;}} scrollEventThrottle={16}>
      <Pressable style={{width:size,height:194}} accessibilityRole="adjustable"
        accessibilityLabel={'Time underwater by '+(monthly?'month':'year')}
        accessibilityValue={{text:bar.name+', '+spoken(bar.minutes)}}
        accessibilityActions={[{name:'increment'},{name:'decrement'}]}
        onAccessibilityAction={e=>adjust(e.nativeEvent.actionName==='increment'?1:-1)}
        onPress={e=>choose(Math.floor(e.nativeEvent.locationX/step))}>
        <View pointerEvents="none" accessibilityElementsHidden>
          <Canvas style={{width:size,height:128-inset,marginTop:surface+inset}}>
            <Group transform={transform}>
              {bars.map((b,i)=>b.minutes>0 && <RoundedRect key={b.name} x={center(i)-8} y={-4}
                width={16} height={4+Math.max(2,128*b.minutes/ticks[ticks.length-1]-inset)}
                r={4} color={i===picked?'white':'#7fc4d4'}/>)}
            </Group>
          </Canvas>
          {bars.map((b,i)=><Text key={b.name} maxFontSizeMultiplier={1.2}
            style={[axis,{position:'absolute',top:surface+154,left:center(i)-step/2,width:step,textAlign:'center'},
              i===picked && {color:'white',fontWeight:'700'}]}>{monthly ? b.name[0] : step<34*Math.min(fontScale,1.2) ? "’"+b.name.slice(-2) : b.name}</Text>)}
          <Text maxFontSizeMultiplier={1.25} style={[{position:'absolute',top:surface+17,color:'white',
            fontWeight:'600',fontSize:13,lineHeight:17},left?{right:size-x+14}:{left:x+14},
            crowded && {backgroundColor:'#11698a',paddingHorizontal:3}]}>{hours(bar.minutes)}</Text>
        </View>
      </Pressable>
    </ScrollView>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{position:'absolute',width:gutter,top:surface}}>
      {labels.map((label,i)=><Text key={label} maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit
        style={[axis,{position:'absolute',left:12,right:4,top:128*(i+1)/ticks.length-18}]}>
        {label}
      </Text>)}
    </View>
  </View>;
}
