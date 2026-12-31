import { Directory, File, Paths } from 'expo-file-system';
import { Share } from 'react-native';

import type { Dive } from '../capture/contracts';
import { localDate } from '../capture/extraction/align';
import { loadRecordings } from '../storage';
import { collections, divejson, mapDive } from './divejson';
import { uddf } from './uddf';

const active=new Set<string>();
let sequence=0;

function remove(entry:Directory|File){
  try {
    entry.delete();
  } catch {
    // Cache cleanup must never change the result of sharing.
  }
}

export async function exportDives(format:'divejson'|'uddf',dives:Dive[],onProgress?:(fraction:number)=>void){
  const now=new Date();
  let entries:(Directory|File)[]=[];
  try {
    entries=Paths.cache.list();
  } catch {
    // A cache listing failure can wait until the next export.
  }
  for(const entry of entries){
    if(/^bloop-\d{4}-\d{2}-\d{2}\.(uddf|divejson)$/.test(entry.name)) remove(entry);
    else if(/^bloop-export-\d+-\d+$/.test(entry.name) && !active.has(entry.name)) remove(entry);
  }
  const dir=new Directory(Paths.cache,'bloop-export-'+now.getTime()+'-'+sequence++);
  const file=new File(dir,'bloop-'+localDate(now)+'.'+format);
  const book=collections();
  const writer=(format==='uddf' ? uddf : divejson)(book,now.toISOString());
  const encoder=new TextEncoder();
  let skipped=0;
  dir.create();
  active.add(dir.name);
  try {
    file.create();
    const handle=file.open();
    const write=(text:string)=>handle.writeBytes(encoder.encode(text));
    try {
      await write(writer.start);
      let last=Date.now();
      for(const [i,row] of dives.entries()){
        const inputs=await loadRecordings(row.id);
        const dive=mapDive(row,inputs,book);
        if(dive) await write(writer.dive(dive,i-skipped));
        else skipped++;
        if(Date.now()-last>=16){
          onProgress?.((i+1)/dives.length);
          await new Promise(resolve=>setTimeout(resolve,0));
          last=Date.now();
        }
      }
      await write(writer.end());
    } finally {
      handle.close();
    }
    onProgress?.(1);
    if(dives.length && skipped===dives.length){
      remove(dir);
      return skipped;
    }
    await Share.share({url:file.uri});
    return skipped;
  } catch(error){
    remove(dir);
    throw error;
  } finally {
    active.delete(dir.name);
  }
}
