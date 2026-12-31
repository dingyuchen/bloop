import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { tripFor } from '../../logbook/book';
import { TripMap } from '../../map/TripMap';
import { sitePosition } from '../../sites';
import { positions, useDives } from '../../storage';
import { colors, type } from '../../theme';
import { details } from '../../trip/details';

function Heading({title}:{title:string}) {
  return <Text accessibilityRole="header" style={{marginHorizontal:24,marginTop:16,marginBottom:2,
    fontSize:15,lineHeight:18,fontWeight:'700',color:colors.meta}}>{title}</Text>;
}

function back(){
  if(router.canGoBack()) router.back();
  else router.replace('/');
}

export default function Trip() {
  const {id}=useLocalSearchParams<{id:string}>();
  const {dives,loading,error}=useDives();
  const {bottom}=useSafeAreaInsets();
  const group=useMemo(()=>tripFor(dives,id),[dives,id]);
  const [points,setPoints]=useState<Awaited<ReturnType<typeof positions>>>();
  useEffect(()=>{
    let current=true;
    positions(group.map(d=>d.id)).catch(()=>undefined).then(result=>{
      if(current) setPoints(result);
    });
    return ()=>{ current=false; };
  },[group]);
  const trip=useMemo(()=>details(group,sitePosition,points),[group,points]);
  const [picked,setPicked]=useState<string>();
  const list=useRef<FlatList>(null);
  const reduced=useReducedMotion();
  const {width,fontScale}=useWindowDimensions();
  const large=fontScale>1.25 || width<360;
  const visible=useRef(new Set<number>());
  const onViewableItemsChanged=useCallback(({viewableItems}:{viewableItems:{index?:number}[]})=>{
    visible.current.clear();
    for(const {index} of viewableItems) if(index!=null) visible.current.add(index);
  },[]);
  const retry=useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(()=>()=>clearTimeout(retry.current),[trip,picked]);
  useEffect(()=>{
    if(!loading && !error && !trip.rows.length) back();
  },[loading,error,trip]);
  function reveal(index:number) {
    if(index<0 || index>=trip.rows.length || visible.current.has(index)) return;
    list.current?.scrollToIndex({index,viewPosition:.65,animated:!reduced});
  }
  function pick(site:string) {
    setPicked(site===picked?undefined:site);
    if(site!==picked) requestAnimationFrame(()=>reveal(trip.rows.findIndex(r=>r.site?.id===site)));
  }
  return <SafeAreaView edges={['top','left','right']} style={{flex:1,backgroundColor:colors.paper}}>
    <Pressable accessibilityRole="button" onPress={back}
      style={{marginLeft:24,minHeight:44,marginBottom:4,justifyContent:'center',alignSelf:'flex-start'}}>
      <Text style={{fontSize:type.item,fontWeight:'600',color:colors.meta}}>Back</Text>
    </Pressable>
    {error && <Text style={{marginHorizontal:24,color:colors.meta}}>Couldn’t load dives.</Text>}
    {!!trip.rows.length && <FlatList ref={list} data={trip.rows} keyExtractor={r=>r.id}
      contentContainerStyle={{paddingBottom:bottom+24}}
      onViewableItemsChanged={onViewableItemsChanged}
      onScrollToIndexFailed={({index,averageItemLength})=>{
        list.current?.scrollToOffset({offset:index*averageItemLength,animated:false});
        retry.current=setTimeout(()=>reveal(index),100);
      }}
      ListHeaderComponent={<>
        {!!trip.sites.length && <TripMap sites={trip.sites} feet={trip.feet} picked={picked} pick={pick}/>}
        <View style={{paddingHorizontal:24,paddingTop:14,paddingBottom:4}}>
          <Text accessibilityRole="header" style={{fontSize:type.site,lineHeight:40,fontWeight:'700',
            letterSpacing:-.6,color:colors.ink}}>{trip.title}</Text>
          {!!trip.dates && <Text style={{fontSize:type.meta,lineHeight:24,fontWeight:'500',color:colors.meta}}>{trip.dates}</Text>}
          <View style={{flexDirection:large?'column':'row',gap:8,marginTop:12}}>
            {trip.metrics.map(([label,value])=><View accessible key={label} style={!large && {flex:1}}>
              <Text style={{fontSize:type.label,lineHeight:16,color:colors.muted}}>{label}</Text>
              <Text style={{fontSize:type.metric,lineHeight:29,fontWeight:'600',letterSpacing:-.3,color:colors.ink}}>{value}</Text>
            </View>)}
          </View>
        </View>
      </>}
      renderItem={({item:r})=>{
        const active=!!picked && r.site?.id===picked;
        const repeats=r.site && r.site.count>1 ? r.site.count+' dives here':'';
        return <>
          {!!r.heading && <Heading title={r.heading}/>}
          <Pressable accessibilityRole="button" accessibilityState={{selected:active}}
            accessibilityLabel={[r.name,r.depth,r.time,r.site?'On map':'',repeats].filter(Boolean).join(', ')}
            onPress={()=>router.dismissTo({pathname:'/',params:{id:r.id}})}
            style={{marginHorizontal:active?0:24,paddingHorizontal:active?24:0,
              backgroundColor:active?'#dcecf4':undefined,borderTopColor:colors.line,borderTopWidth:1,
              paddingVertical:8,columnGap:large?0:8,
              minHeight:44,flexDirection:large?'column':'row',alignItems:large?'flex-start':'center',justifyContent:'center'}}>
            <Text style={{fontSize:type.item,fontWeight:'600',color:colors.ink,flex:large?undefined:1}}>{r.name}</Text>
            {[r.depth,r.time].map((value,i)=>!!value && <Text key={i} style={{fontSize:type.item,
              minWidth:large?0:i?62:56,textAlign:'right',fontVariant:['tabular-nums'],color:colors.meta}}>{value}</Text>)}
          </Pressable>
        </>;
      }}
      ListFooterComponent={trip.seen ? <><Heading title="Seen"/>
        <Text style={{marginHorizontal:24,fontSize:16,color:colors.ink}}>{trip.seen}</Text></>:undefined}/>}
  </SafeAreaView>;
}
