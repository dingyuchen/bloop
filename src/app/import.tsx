import { router, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, Pressable, ScrollView, Text } from 'react-native';
import { demoComputer, session, type Computer, type State } from '../computer/session';
import * as storage from '../storage';
import { colors } from '../theme';

function nativeComputer(native:typeof import('../../modules/dive-computer'),subs:{remove():void}[]):Computer {
  return {...native,scan(events){
    subs.splice(0).forEach(s=>s.remove());
    subs.push(native.addComputerListener('dive',events.dive),native.addComputerListener('bluetooth',events.bluetooth),
      native.addComputerListener('devices',events.devices),native.addComputerListener('progress',events.progress));
    return native.startScan();
  }};
}

const titles={
  off:'Bluetooth is off. Turn it on in Settings.',
  unauthorized:'Allow Bluetooth access in Settings to find your computer.',
  unsupported:'This device doesn’t support Bluetooth LE. Use a compatible iPhone.',
  connecting:'Connecting…', downloading:'Downloading…', saving:'Saving dives…', cancelling:'Cancelling… This can take half a minute.',
};

function Button({title,press}:{title:string;press():void}) {
  return <Pressable accessibilityRole="button" onPress={press}
    style={{minHeight:48,justifyContent:'center',padding:14,backgroundColor:colors.ink,borderRadius:16}}>
    <Text style={{color:colors.paper,fontSize:18,fontWeight:'600'}}>{title}</Text>
  </Pressable>;
}

export default function Import() {
  const {demo}=useLocalSearchParams<{demo?:string}>();
  const active=useRef<ReturnType<typeof session>|null>(null);
  const [state,setState]=useState<State>({phase:'searching',devices:[]});
  useFocusEffect(useCallback(()=>{
    const subs:{remove():void}[]=[];
    let closed=false;
    function start(computer:Computer) {
      if (closed) return;
      active.current=session(computer,storage,setState);
      void active.current.scan();
    }
    if (__DEV__ && demo==='1') start(demoComputer());
    else void import('../../modules/dive-computer').then(native=>start(nativeComputer(native,subs)),()=>{
      if (!closed) setState({phase:'unsupported'});
    });
    return ()=>{
      closed=true;
      const done=active.current?.close();
      active.current=null;
      void done?.then(()=>subs.forEach(s=>s.remove()));
    };
  },[demo]));
  const busy=state.phase==='connecting'||state.phase==='downloading';
  const cancel=()=>active.current?.cancel();
  usePreventRemove(busy||state.phase==='saving'||state.phase==='cancelling',cancel);
  const title=state.phase==='result'?state.message:state.phase==='searching'
    ?state.devices.length?'Choose a computer':'Searching for computers…':titles[state.phase];
  useEffect(()=>{AccessibilityInfo.announceForAccessibility(title);},[title]);
  return <ScrollView style={{backgroundColor:colors.paper}} contentContainerStyle={{padding:24,gap:18,paddingBottom:64}}>
    <Text accessibilityRole="header" style={{fontSize:23,fontWeight:'600',color:colors.ink}}>{title}</Text>
    {state.phase==='searching' && (state.devices.length
      ? state.devices.map(d=><Button key={d.id} title={d.name} press={()=>void active.current?.download(d.id)}/>)
      : <Text style={{fontSize:18,color:colors.meta}}>Turn on Bluetooth on your dive computer (often in its menu) and close the maker’s app.</Text>)}
    {state.phase==='unauthorized' && <Button title="Open Settings" press={()=>void Linking.openSettings()}/>}
    {state.phase==='downloading' && <Text style={{fontSize:19,color:colors.meta}}>
      {state.fraction!=null?Math.round(state.fraction*100)+'% · ':''}{state.dives} {state.dives===1?'dive':'dives'} received
    </Text>}
    {busy && <Button title="Cancel" press={cancel}/>}
    {state.phase==='result' && <>
      {state.retry && <Button title="Try again" press={()=>void active.current?.scan()}/>}
      <Button title="View logbook" press={()=>router.canGoBack()?router.back():router.replace('/')}/>
    </>}
  </ScrollView>;
}
