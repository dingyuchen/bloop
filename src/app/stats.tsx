import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chart } from '../stats/Chart';
import { periods, summary } from '../stats/summary.ts';
import { useDives } from '../storage';
import { colors, spacing, type } from '../theme';

const nav = {fontSize:type.item,fontWeight:'600',color:colors.meta} as const;
const heading = {marginTop:26,marginBottom:6,fontSize:21,lineHeight:25,letterSpacing:-0.3,
  fontWeight:'700',color:colors.ink} as const;

function Counts({title,items}:{title:string; items:{name:string;count:number}[]}) {
  if (!items.length) return null;
  return <>
    <Text accessibilityRole="header" style={heading}>{title}</Text>
    {items.map(({name,count})=><View key={name} accessible style={{flexDirection:'row',gap:12,paddingVertical:7}}>
      <Text style={{flex:1,fontSize:type.item,lineHeight:22,color:colors.ink}}>{name}</Text>
      <Text style={{fontSize:type.item,lineHeight:22,color:colors.ink,fontWeight:'700',fontVariant:['tabular-nums']}}>{count}</Text>
    </View>)}
  </>;
}

export default function Stats() {
  const {dives,loading} = useDives();
  const {top,bottom} = useSafeAreaInsets();
  const {width,fontScale} = useWindowDimensions();
  const stack = width/fontScale<315;
  const [selected,setYear] = useState<string>();
  const book = useMemo(()=>periods(dives),[dives]);
  const stats = useMemo(()=>summary(book,selected),[book,selected]);
  const {year,count,detail,bars,monthly,records,seen,buddies} = stats;

  return <View style={{flex:1,paddingTop:top,backgroundColor:colors.paper}}>
    <View style={{height:44,justifyContent:'center',alignItems:'center'}}>
      <Pressable accessibilityLabel="Done" accessibilityRole="button" onPress={()=>router.canGoBack()?router.back():router.replace('/')}
        style={{position:'absolute',left:spacing.gutter,height:44,minWidth:44,justifyContent:'center'}}>
        <Text style={nav} maxFontSizeMultiplier={1.4}>Done</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[nav,{color:colors.ink}]} maxFontSizeMultiplier={1.4}>Stats</Text>
    </View>
    {!dives.length ? !loading && <Text style={[heading,{textAlign:'center'}]}>No dives yet</Text> :
      <ScrollView contentContainerStyle={{paddingBottom:bottom+100}}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          contentContainerStyle={{paddingHorizontal:12,paddingTop:2.5,paddingBottom:17.5}}>
          {[undefined,...[...book.years.keys()].reverse()].map(y=>{
            const label = y ?? 'All time';
            return <Pressable key={label} accessibilityLabel={label} accessibilityRole="button"
              accessibilityState={{selected:y===year}} onPress={()=>setYear(y)}
              style={{minHeight:44,justifyContent:'center'}}>
              <Text style={[nav,{fontSize:type.meta,lineHeight:19,paddingVertical:9,paddingHorizontal:14,
                borderRadius:20,overflow:'hidden'},y===year && {backgroundColor:colors.ink,color:'white'}]}>
                {label}
              </Text>
            </Pressable>;
          })}
        </ScrollView>
        <View style={{paddingHorizontal:spacing.gutter}}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={{color:colors.ink,fontSize:52,lineHeight:60,fontWeight:'700',letterSpacing:-1.5}}>
            {count}{count===1?' dive':' dives'}
          </Text>
          {!!detail && <Text style={{color:colors.meta,fontSize:type.meta,lineHeight:24,fontWeight:'500'}}>{detail}</Text>}
        </View>
        {bars.some(b=>b.minutes>0) && <Chart key={year ?? 'all'} bars={bars} monthly={monthly}/>}
        <View style={{paddingHorizontal:spacing.gutter}}>
          {!!records.length && <Text accessibilityRole="header" style={heading}>Records</Text>}
          {records.map(({title,id,caption,value},i)=><Pressable key={title}
            accessibilityRole="button" accessibilityLabel={[title,value,caption].join(', ')}
            onPress={()=>router.dismissTo({pathname:'/',params:{id}})}
            style={{minHeight:58,paddingVertical:8,borderTopWidth:i?1:0,borderColor:colors.line,
              flexDirection:stack?'column':'row',alignItems:stack?'flex-start':'center',columnGap:12}}>
            <View style={!stack && {flex:1}}>
              <Text style={{color:colors.ink,fontSize:type.item,lineHeight:22,fontWeight:'700'}}>{title}</Text>
              <Text style={{color:colors.meta,fontSize:15,lineHeight:18}}>{caption}</Text>
            </View>
            <Text style={{color:colors.ink,fontSize:type.metric,fontWeight:'600',letterSpacing:-0.3,flexShrink:1}}>{value}</Text>
          </Pressable>)}
          <Counts title="Seen most" items={seen}/>
          <Counts title="Dived with" items={buddies}/>
        </View>
      </ScrollView>}
  </View>;
}
