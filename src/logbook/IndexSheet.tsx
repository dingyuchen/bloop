import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Linking, FlatList, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Dive } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft';
import { diveDay } from '../storage/row';
import { colors } from '../theme';
import { trips } from './book';

function date(day: string) {
  if(!day) return 'Unknown date';
  return formatField('date', day) + ' ' + day.slice(0,4);
}

function range(start: string, end: string) {
  if (start === end) return date(start);
  const first = start.slice(0,7) === end.slice(0,7) ? Number(start.slice(-2))
    : start.slice(0,4) === end.slice(0,4) ? formatField('date', start) : date(start);
  return first + ' – ' + date(end);
}

function link(title: string, url: string) {
  return <Text accessibilityRole="link" style={{textDecorationLine:'underline'}}
    onPress={() => void Linking.openURL(url)}>{title}</Text>;
}

function Credits() {
  return <ScrollView>
    <Text selectable style={{fontSize:17,lineHeight:26,color:colors.ink,marginVertical:20}}>
      Dive sites © {link('OpenStreetMap contributors','https://www.openstreetmap.org/copyright')}, {link('Diver Earth','https://diverearth.com')}, {link('OpenDiving Commons','https://github.com/opendiving/opendiving-commons')} and {link('Thermocline','https://github.com/616fun/thermocline-site-data/releases/tag/v2026-11-23')}. The modified list is available under the {link('Open Database License (ODbL 1.0)','https://opendatacommons.org/licenses/odbl/1-0/')}.
      {'\n\n'}Town names adapted from {link('GeoNames','https://www.geonames.org/')} under {link('CC BY 4.0','https://creativecommons.org/licenses/by/4.0/')}.
      {'\n\n'}Includes {link('Wikidata (CC0)','https://www.wikidata.org/wiki/Wikidata:Licensing')}, Natural Earth and NOAA Florida Keys and Thunder Bay National Marine Sanctuaries (public domain).
      {'\n\n'}For logging only. Names, positions, access, legal dive status and hazards are unverified. Some wrecks are protected.
    </Text>
  </ScrollView>;
}

export function IndexSheet({dives, transcript, close, jump}: {
  dives: Dive[]; transcript?: string; close():void; jump(id:string):void;
}) {
  const [about,setAbout] = useState(false);
  const [search,setSearch] = useState('');
  // The field owns its text. This only refills it after the credits page.
  const [restored,setRestored] = useState('');
  // Filtering a long logbook between two key presses can lose the second letter.
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typed = useRef('');
  useEffect(()=>()=>clearTimeout(pause.current),[]);
  function type(text:string) {
    typed.current=text;
    clearTimeout(pause.current);
    pause.current=setTimeout(()=>setSearch(text),200);
  }
  const query = useDeferredValue(search).trim().toLowerCase();
  const groups = useMemo(()=>trips(dives).map(group=>({
    header:{
      title: group[0].fields.location || 'Unknown place',
      info: range(diveDay(group[group.length-1]),diveDay(group[0]))+' · '+group.length+(group.length===1?' dive':' dives')
    },
    entries:group.map(d=>{
      const f=d.fields;
      return {d,text:[f.siteName,f.location,f.buddies,f.marineLife,f.notes].join(' ').toLowerCase()};
    })
  })),[dives]);
  const rows = useMemo(()=>groups.flatMap(({header,entries})=>entries.filter(e=>e.text.includes(query))
    .map(({d},i)=>({d,header:i===0?header:null}))),[groups,query]);
  return <Modal presentationStyle="pageSheet" onRequestClose={close}>
    <SafeAreaView style={{flex:1,paddingHorizontal:22,backgroundColor:colors.paper}}>
      <View style={{flexDirection:'row',alignItems:'center',minHeight:48}}>
        <Text accessibilityRole="header" style={{flex:1,fontSize:23,color:colors.ink,fontWeight:'700'}}>
          {about?'About the dive site list':transcript===undefined?'All dives':'Transcript'}
        </Text>
        <Button title={about?"Back":"Done"} onPress={about?()=>setAbout(false):close}/>
      </View>
      {about ? <Credits/> : transcript!==undefined ? <ScrollView><Text selectable style={{color:colors.ink,fontSize:17}}>
        {transcript || 'No transcript recorded.'}
      </Text></ScrollView> : <>
        <TextInput placeholder="Search dives" accessibilityLabel="Search dives" clearButtonMode="while-editing"
          defaultValue={restored} onChangeText={type} autoCorrect={false} autoCapitalize="none"
          style={{backgroundColor:'white',color:colors.ink,borderRadius:12,minHeight:46,padding:12,fontSize:17}}/>
        <FlatList data={rows} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
          ListEmptyComponent={<Text>No matches</Text>} keyExtractor={({d})=>d.id}
          renderItem={({item:{d,header}})=><>
            {header && <View style={{marginTop:24,marginBottom:8}}>
              <Text accessibilityRole="header" style={{color:colors.ink,fontSize:21,fontWeight:'700'}}>{header.title}</Text>
              <Text style={{color:colors.muted}}>{header.info}</Text>
            </View>}
            <Pressable accessibilityRole="button" onPress={()=>jump(d.id)}
              style={{paddingVertical:14,borderTopColor:colors.line,borderTopWidth:1}}>
              <Text style={{color:colors.ink,fontSize:18,fontWeight:'600'}}>{d.fields.siteName || 'Unnamed dive'}</Text>
              <Text style={{color:colors.meta}}>{[date(diveDay(d)),formatField('maxDepth',d.fields.maxDepth),
                formatField('durationMinutes',d.fields.durationMinutes)].filter(Boolean).join(' · ')}</Text>
            </Pressable>
          </>}/>
        <Pressable accessibilityRole="link" onPress={()=>{setRestored(typed.current);setAbout(true);}} style={{minHeight:44,justifyContent:'center'}}>
          <Text style={{color:colors.meta,textDecorationLine:'underline'}}>About the dive site list</Text>
        </Pressable>
      </>}
    </SafeAreaView>
  </Modal>;
}
