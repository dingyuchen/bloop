import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plot } from '../../profile/Plot';
import { getDive, loadRecordings } from '../../storage';
import { shown } from '../../storage/row';
import { colors } from '../../theme';

type Rows=Awaited<ReturnType<typeof loadRecordings>>;
const link={fontSize:17,fontWeight:'600',color:colors.meta} as const;

export default function ProfileScreen() {
  const {id}=useLocalSearchParams<{id:string}>();
  return <Profile key={id} id={id}/>;
}

function Profile({id}:{id:string}) {
  const {top}=useSafeAreaInsets();
  const [dive,setDive]=useState<Awaited<ReturnType<typeof getDive>>>(null);
  const fields=dive && shown(dive);
  const [rows,setRows]=useState<Rows|null>();
  const [selected,select]=useState(0);
  useEffect(()=>{
    let live=true;
    Promise.all([getDive(id),loadRecordings(id)]).then(([entry,entries])=>{
      if (live) setDive(entry);
      if (live) setRows(entries.filter(r=>r.dive.recordings[0].profile?.depth?.times.length));
    }).catch(()=>{if (live) setRows(null);});
    return ()=>{live=false;};
  },[id]);
  const row=rows?.[selected];
  return <View style={{flex:1,paddingTop:top}}>
    <View style={{height:44,justifyContent:'center',paddingHorizontal:24}}>
      <Pressable accessibilityRole="button" style={{alignSelf:'flex-start',minHeight:44,justifyContent:'center'}}
        onPress={()=>router.canGoBack()?router.back():router.replace('/')}>
        <Text maxFontSizeMultiplier={1.4} style={link}>Done</Text>
      </Pressable>
      <Text pointerEvents="none" maxFontSizeMultiplier={1.4} numberOfLines={1}
        style={[link,{position:'absolute',left:94,right:94,textAlign:'center',color:colors.ink}]}>
        {fields?.siteName || 'Dive profile'}
      </Text>
    </View>
    {rows && rows.length>1 && <View style={{flexDirection:'row',paddingHorizontal:24,gap:12}}>
      {rows.map(({key,dive,source},i)=>{
        const device=dive.recordings[0].device;
        const name=[device?.brand??source.vendor,device?.model??source.product].join(' ');
        return <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:i===selected}}
          style={{flex:1,minHeight:44,justifyContent:'center'}} onPress={()=>select(i)}>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.3} style={{fontSize:15,color:colors.meta,fontWeight:i===selected?'700':'400'}}>{name}</Text>
        </Pressable>;
      })}
    </View>}
    {row ? <Plot key={row.key} dive={row.dive} feet={fields?.maxDepth?.unit==='feet'}/> :
      <Text style={{padding:24,color:colors.meta,fontSize:17}}>
        {rows===null?'Couldn’t load recording.':!rows?'Loading…':'No recording'}
      </Text>}
  </View>;
}
