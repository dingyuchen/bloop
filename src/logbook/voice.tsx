import { shown } from '../storage/row.ts';
import { useEffect, useRef, useState } from 'react';
import { Alert, AccessibilityInfo, AppState, Pressable, Text, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import * as speech from '../../modules/dive-speech';
import type { Dive, DiveDraft, FieldId, FieldPatch } from '../capture/contracts';
import { useFlights, wordStyle } from '../capture/useFlights';
import { BubbleOverlay, WaterSurface } from '../effects';
import { getSiteMatcher, pastSites } from '../sites';
import type { Suggestions } from '../sites/mention';
import { fieldSpeech, spokenSite } from './fieldSpeech';

type Session = { settled?:boolean; release():void; cancel():void };
export function useVoice(commit:(d:Dive,f:FieldId,v:DiveDraft[FieldId],location?:string,suggestions?:Suggestions)=>void, flights:ReturnType<typeof useFlights>, dives:Dive[]) {
  const {overlay,viewport,words:wordRefs}=flights;
  const pending = useRef(Promise.resolve());
  const session = useRef<Session | null>(null);
  const finishButton=useRef<React.ComponentRef<typeof Pressable>>(null);
  const [words,setWords] = useState('');
  const [handsFree,setHandsFree] = useState(false);
  const [busy,setBusy] = useState(false);
  const {height} = useWindowDimensions();
  const reduced = useReducedMotion();
  const waterLevel = useSharedValue(height-176);
  const position = useAnimatedStyle(()=>({top:waterLevel.get() + (reduced ? 8 : 20)}));
  const amplitude = useSharedValue(0.6);
  const time = useSharedValue(0);
  useEffect(()=>{
    if (!busy) waterLevel.set(height-176);
  },[busy,height,waterLevel]);
  useEffect(()=>{
    const sub = AppState.addEventListener('change',state=>{
      if(state==='background') session.current?.release();
    });
    return ()=>{sub.remove(); session.current?.cancel();};
  },[]);

  function begin(d:Dive,field:FieldId,keyboard:()=>void,accessible:boolean) {
    if(session.current?.settled){
      session.current.cancel();
      flights.reset();
    }
    if(session.current) return;
    setBusy(true);
    setHandsFree(accessible);
    setWords('Preparing…');
    const parts = new Map<string,string>();
    let started=false, finishing=false, ended=false;
    flights.setSurface(height-176);
    const restore = flights.form.current?.hold(field,bottom=>{
      if(ended || reduced) return 0;
      const level = height - Math.min(400,Math.max(230,height-bottom-24));
      flights.setSurface(level);
      waterLevel.set(withTiming(level,{duration:380}));
      return bottom+24-level;
    });
    const listeners: {remove():void}[] = [];
    function listen(){
      listeners.push(
        speech.addSpeechListener('transcript',p=>{
          parts.set(p.id,p.text);
          setWords([...parts.values()].join(' '));
        }),
        speech.addSpeechListener('level',e=>amplitude.set(0.6+e.level)),
        speech.addSpeechListener('error',({code})=>{
          if(finishing) return;
          // A call or a lost microphone keeps the words already spoken.
          if(started && code==='interrupted' && parts.size) void finish();
          else fail();
        }),
      );
    }
    function cleanup(){
      listeners.forEach(s=>s.remove());
      if(started) pending.current=speech.cancelSpeech().catch(()=>{});
    }
    function end(){
      if(ended) return;
      ended=true;
      cleanup();
      restore?.();
      session.current=null;
      setWords('');
      setBusy(false);
    }
    function fail(){
      if(ended) return;
      end();
      Alert.alert('Voice input unavailable','Use the keyboard instead?',[
        {text:'Cancel',style:'cancel'},{text:'Use keyboard',onPress:keyboard}
      ]);
    }
    function drain(){
      if(ended) return;
      waterLevel.set(withTiming(height-176,{duration:350}));
      setTimeout(end,360);
    }
    async function finish(){
      if(finishing || ended) return;
      finishing=true;
      setHandsFree(false);
      try {
        await speech.stopSpeech();
        started=false;
        if(ended) return;
        cleanup();
        if(session.current) session.current.settled=true;
        const text = [...parts.values()].join(' ');
        const site = field === 'siteName' ? spokenSite(text,
          { location: shown(d).location, past: pastSites([...dives].reverse()) }, getSiteMatcher()) : undefined;
        const value = site?.siteName ?? fieldSpeech(field,text,shown(d),new Date());
        if(value===undefined){
          setWords('Couldn’t understand that.');
          setTimeout(drain,1500);
          return;
        }
        const item = Array.isArray(value) ? value.at(-1) : value;
        if(item!==undefined) flights.animate({field,value:item,wordIds:['edit'],phraseId:'edit'} as FieldPatch,
          shown(d),{...shown(d),[field]:value});
        commit(d,field,value,site?.location,site?.suggestions);
        setTimeout(drain,reduced?300:1250);
      } catch { fail(); }
    }
    session.current={
      release(){ if(started) void finish(); else if(!finishing) end(); },
      cancel:end,
    };
    async function start(){
      if(ended) return;
      if(await speech.getSpeechAvailability()!=='available' || ended ||
        await speech.requestSpeechPermission()!=='granted') return fail();
      if(ended) return;
      listen();
      await speech.startSpeech();
      if(ended) return speech.cancelSpeech();
      started=true;
      setWords('Listening…');
    }
    if(!reduced) {
      time.set(withTiming(12,{duration:12000}));
    }
    pending.current=pending.current.then(start).catch(fail);
  }
  const water={waterLevel,time,amplitude};
  return {busy,begin,release:()=>{if(!handsFree) session.current?.release();},
    layer:<>
      <WaterSurface {...water}/>
      {busy && <Animated.View accessibilityViewIsModal={handsFree} ref={viewport} collapsable={false} style={[{position:'absolute',left:24,right:24,...(reduced ? {animationName:{from:{opacity:0},to:{opacity:1}},animationDuration:180} : {})},position]}>
        <Text ref={node=>{if(node) wordRefs.current.set('edit',{node,text:words});}}
          accessibilityRole="alert" numberOfLines={4} ellipsizeMode="head" maxFontSizeMultiplier={1} style={{...wordStyle,...(reduced?{fontSize:21,lineHeight:24}:{}),color:'white'}}>{words}</Text>
        {handsFree ? <Pressable ref={finishButton} accessibilityRole="button"
          onLayout={()=>{if(finishButton.current) AccessibilityInfo.sendAccessibilityEvent(finishButton.current,'focus');}}
          onPress={()=>session.current?.release()}>
          <Text style={{color:'white',fontSize:17,textAlign:'center',padding:12}}>Finish</Text>
        </Pressable> :
          <Text maxFontSizeMultiplier={1.2} style={{color:'white',marginTop:6}}>Release when you&apos;re done</Text>}
      </Animated.View>}
      {busy && <BubbleOverlay ref={overlay} {...water}/>}
    </>};
}
