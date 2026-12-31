import { Preview } from '../profile/Preview';
import { share } from '../logbook/share';
import { pendingSites, type Suggestions } from '../sites/mention';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { scrollTo, useAnimatedStyle, useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Dive, DiveDraft, FieldId } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft';
import { DiveForm } from '../components/DiveForm';
import { getSiteMatcher } from '../sites';
import { applyEdit, type Edit, ordered, saveTokens } from '../logbook/book';
import { IndexSheet } from '../logbook/IndexSheet';
import { useFlights } from '../capture/useFlights';
import { useVoice } from '../logbook/voice';
import { diveDay, shown } from '../storage/row';
import { deleteDive, saveDive, useDives } from '../storage';
import { colors } from '../theme';

const step = 10;
const link = {fontSize:17,color:colors.meta,fontWeight:'600',padding:12,minHeight:44} as const;

const Bar=memo(function Bar({height}:{height:number}){
  return <View style={{width:3,marginHorizontal:3.5,backgroundColor:'#7fc4d4',opacity:0.6,borderRadius:2,height}}/>;
});

export default function Home(){
  const {id} = useLocalSearchParams<{id?:string}>();
  const data = useDives();
  const dives = useMemo(()=>ordered(data.dives),[data.dives]);
  const count = dives.length;
  const [selected,select] = useState(id);
  const [sheet,setSheet] = useState<'index'|'transcript'>();
  const [undo,setUndo] = useState<Edit>();
  const [newToken]=useState(saveTokens);
  useEffect(()=>{
    if(data.loading) return;
    const idle=requestIdleCallback(()=>{getSiteMatcher();});
    return ()=>cancelIdleCallback(idle);
  },[data.loading]);
  const [failed,setFailed] = useState(new Set<string>());
  const {width,fontScale} = useWindowDimensions();
  const {top,bottom} = useSafeAreaInsets();
  const index = dives.findIndex(d=>d.id===selected);
  const at = index<0 ? count-1 : index;
  const dive = dives[at];
  const pages = useAnimatedRef<FlatList<Dive>>();
  const strip = useAnimatedRef<ScrollView>();
  const scrubbing = useSharedValue(false);
  const current = useSharedValue(-1);
  const [opened,setOpened] = useState({id,captured:data.captured});
  if(opened.id!==id || opened.captured!==data.captured){
    setOpened({id,captured:data.captured});
    if (id && opened.id!==id) select(id);
    else if (opened.captured!==data.captured) select(data.captured.id);
  }
  useEffect(()=>{
    if (id) router.setParams({id:''});
  },[id]);
  useEffect(()=>{
    const timer=setTimeout(()=>setUndo(undefined),6000);
    return ()=>clearTimeout(timer);
  },[undo]);

  function persist(next:Dive,previous?:Edit){
    const currentSave=newToken();
    setUndo(undefined);
    void saveDive(next,true).then(()=>{
      setFailed(old=>{const ids=new Set(old);ids.delete(next.id);return ids;});
      if(currentSave()) setUndo(previous);
    },()=>{
      setFailed(old=>new Set(old).add(next.id));
      Alert.alert('Couldn’t save your changes.','Your edit is still on the page. Tap Retry to save it.');
    });
  }
  function edit(patch:Edit,revert=false){
    const latest=data.latest(patch.id);
    if(!latest) return;
    const {next,undo}=applyEdit(latest,patch,pendingSites);
    select(next.id);
    persist(next,revert?undefined:undo);
  }
  function commit(d:Dive,field:FieldId,value:DiveDraft[FieldId],location?:string,suggestions?:Suggestions){
    const fields:DiveDraft={[field]:value};
    if(field==='siteName' && location!==undefined && data.latest(d.id)?.fields.location===d.fields.location)
      fields.location=location || undefined;
    const pending=pendingSites.get(d.id);
    if(field==='location' && pending) suggestions={...pending,location:undefined};
    edit({id:d.id,fields,suggestions});
  }
  const flights = useFlights();
  const {root} = flights;
  const voice = useVoice(commit,flights,dives);

  const fromScroll = useRef<string | null>(null);
  useLayoutEffect(()=>{
    const synced = fromScroll.current===dive?.id;
    fromScroll.current=null;
    if(at<0 || synced) return;
    scheduleOnUI(()=>{
      'worklet';

      current.set(at);
      scrubbing.set(false);
      scrollTo(pages,at*width,0,false);
      scrollTo(strip,at*step,0,false);
    });
  },[at,dive?.id,count,width,fontScale,current,pages,strip,scrubbing,voice.busy,sheet,data.captured]);
  function choose(i:number){
    if(!dives[i]) return;
    fromScroll.current=dives[i].id;
    select(dives[i].id);
  }
  const pageScroll = useAnimatedScrollHandler({
    onBeginDrag(){scrubbing.set(false);},
    onScroll(e){
      if(scrubbing.get()) return;
      const x = e.contentOffset.x/width;
      scrollTo(strip,x*step,0,false);
      const i=Math.round(x);
      if(i!==current.get()){current.set(i);scheduleOnRN(choose,i);}
    }
  });
  const stripScroll = useAnimatedScrollHandler({
    onBeginDrag(){scrubbing.set(true);},
    onScroll(e){
      if(!scrubbing.get()) return;
      const i=Math.round(e.contentOffset.x/step);
      if(i!==current.get()){
        current.set(i);
        scrollTo(pages,i*width,0,false);
        scheduleOnRN(choose,i);
      }
    }
  });
  const heights=useMemo(()=>{
    const depths=dives.map(d=>shown(d).maxDepth).map(m=>m ? m.value*(m.unit==='feet'?0.3048:1):0);
    const factor=100/Math.max(30,...depths);
    return depths.map(depth=>Math.max(7,depth*factor));
  },[dives]);
  const marker=useAnimatedStyle(()=>({height:heights[current.get()]??7}));
  const bars=useMemo(()=>heights.map((height,i)=><Bar key={dives[i].id} height={height}/>),[dives,heights]);
  function menu(){
    ActionSheetIOS.showActionSheetWithOptions({
      options:['Transcript','Export dive','Delete','Cancel'],destructiveButtonIndex:2,cancelButtonIndex:3,
    },i=>{
      if(i===0) setSheet('transcript');
      if(i===1) share([dive]);
      if(i===2) Alert.alert('Delete this dive?', dive.computer ? 'This also deletes its transcript and dive computer data.' : 'This also deletes its transcript.', [
        {text:'Cancel',style:'cancel'},
        {text:'Delete',style:'destructive',onPress:()=>{
          void deleteDive(dive.id).then(()=>{
            newToken();
            setUndo(undefined);
            select((dives[at+1]??dives[at-1])?.id);
          },()=>Alert.alert('Couldn’t delete this dive.'));
        }}
      ]);
    });
  }
  const anchor=width*0.38;
  return <View ref={root} collapsable={false} style={{flex:1,paddingTop:top,paddingBottom:176}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:12}}>
      <Pressable accessibilityRole="button" disabled={voice.busy} onPress={()=>setSheet('index')}>
        <Text maxFontSizeMultiplier={1.5} style={link}>All dives</Text>
      </Pressable>
      {dive && <>
        <Pressable accessibilityRole="button" disabled={voice.busy} onPress={()=>router.push('/stats')}>
          <Text maxFontSizeMultiplier={1.5} style={link}>Stats</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={voice.busy} accessibilityLabel="Dive menu" onPress={menu}>
          <Text maxFontSizeMultiplier={1.5} style={link}>•••</Text>
        </Pressable>
      </>}
    </View>
    {data.error && <Text accessibilityRole="alert">Couldn’t load your dives.</Text>}
    {dive ? <Animated.FlatList key={width} ref={pages} data={dives} horizontal pagingEnabled
      scrollEnabled={!voice.busy} showsHorizontalScrollIndicator={false} bounces={false}
      initialScrollIndex={at} initialNumToRender={3} windowSize={5} maxToRenderPerBatch={3}
      keyExtractor={d=>d.id} getItemLayout={(_,i)=>({length:width,offset:i*width,index:i})}
      onScroll={pageScroll} scrollEventThrottle={16}
      renderItem={({item,index})=>{
        const active=item.id===dive.id;
        const date=diveDay(item);
        return <View style={{width}} pointerEvents={voice.busy?'none':'auto'} accessibilityElementsHidden={!active || voice.busy}>
          <DiveForm profile={Math.abs(index-at)<=2 && <Preview dive={item} disabled={voice.busy}/>} ref={active?flights.form:undefined} editable dives={dives} speaking={voice.busy} draft={shown(item)} entry={item.fields}
            displayOverrides={{date:date?formatField('date',date)+' '+date.slice(0,4):'Unknown date',...(active?flights.displayOverrides:{})}}
            hiddenFields={active?flights.hiddenFields:undefined} hiddenItems={active?flights.hiddenItems:undefined}
            onPull={()=>{if(!voice.busy)setSheet('index');}}
            voice={(f,k,a)=>voice.begin(item,f,k,a)} release={voice.release}
            suggestions={pendingSites.get(item.id)} onChange={(f,v,l)=>commit(item,f,v,l)}/>
        </View>;
      }}/> : <View style={{flex:1,alignItems:'center',justifyContent:'center',gap:8,paddingHorizontal:24}}>
        <Text style={{fontSize:23,color:colors.ink,fontWeight:'600'}}>{data.loading?'Loading dives…':'No dives yet'}</Text>
        {!data.loading && <Text style={{color:colors.meta,fontSize:17}}>Describe your first dive out loud.</Text>}
        {!data.loading && <Pressable accessibilityRole="button" onPress={()=>router.push('/import')}>
          <Text maxFontSizeMultiplier={1.5} style={{...link,textAlign:'center'}}>Import from dive computer</Text>
        </Pressable>}
      </View>}
    {voice.layer}
    <Animated.View pointerEvents={voice.busy?'none':'auto'} accessibilityElementsHidden={voice.busy}
      style={{position:'absolute',bottom:0,width,height:176,opacity:voice.busy?0:1,transitionProperty:'opacity',transitionDuration:150}}>
      {dive && <>
        <Animated.ScrollView ref={strip} horizontal bounces={false} decelerationRate="fast" snapToInterval={step}
          showsHorizontalScrollIndicator={false} onScroll={stripScroll} scrollEventThrottle={16}
          contentContainerStyle={{paddingLeft:anchor-5,paddingRight:width-anchor-5}}>
          {bars}
        </Animated.ScrollView>
        <Animated.View pointerEvents="none" style={[marker,{position:'absolute',left:anchor-2.5,width:5,borderRadius:3,
          backgroundColor:'white'}]}/>
        <View pointerEvents="none" style={{position:'absolute',bottom:Math.max(37,bottom),left:24,right:24,flexDirection:'row',gap:10}}>
          {!!shown(dive).location && <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={{flexShrink:1,fontSize:15,color:'white'}}>
            {shown(dive).location}
          </Text>}
          <Text maxFontSizeMultiplier={1.5} style={{fontSize:15,color:'white',opacity:0.75}}>{at+1} of {count}</Text>
        </View>
      </>}
      <View style={{position:'absolute',top:46,left:12,right:20,flexDirection:'row-reverse',gap:8,alignItems:'center'}}>
      <Pressable accessibilityRole="button" accessibilityLabel="Log a dive" onPress={()=>router.push('/capture')}
        style={{flexShrink:1,backgroundColor:'white',borderRadius:28,minHeight:48,justifyContent:'center',paddingHorizontal:20}}>
        <Text maxFontSizeMultiplier={1.6} style={{color:colors.ink,fontSize:16,fontWeight:'600'}}>Log a dive</Text>
      </Pressable>
      {dive && (failed.has(dive.id)||undo?.id===dive.id) &&
        <Pressable accessibilityRole="button" style={{flexShrink:1,backgroundColor:colors.ink,borderRadius:24}}
          onPress={()=>failed.has(dive.id)?persist(dive):undo && edit(undo,true)}>
          <Text maxFontSizeMultiplier={1.6} style={{...link,color:'white'}}>{failed.has(dive.id)?'Retry':'Saved. Undo'}</Text>
        </Pressable>}
      </View>
    </Animated.View>
    {sheet && <IndexSheet dives={dives} transcript={sheet==='transcript'?dive?.transcript:undefined}
      close={()=>setSheet(undefined)} jump={id=>{select(id);setSheet(undefined);}}/>}
  </View>;
}
