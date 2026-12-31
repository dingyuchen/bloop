import { randomUUID } from 'expo-crypto';
import type { ComputerDive, DiveSource, DownloadedDive, DownloadResult } from '../../modules/dive-computer';
import { reading, matchDives, toFields } from '../computer/merge.ts';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState, useRef } from 'react';
import type { Dive } from '../capture/contracts';
import { decodeDive, sortKey } from './row.ts';

import { ordered, queue } from '../logbook/book.ts';

async function open() {
  const db = await openDatabaseAsync('bloop.db');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!row || row.user_version > 3) throw new Error('Unsupported logbook version');
  if (row.user_version === 0) {
    await db.withTransactionAsync(() =>
      db.execAsync(`
      CREATE TABLE dives(id TEXT PRIMARY KEY NOT NULL, date TEXT NOT NULL, created TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX dives_date ON dives(date DESC, created DESC);
      PRAGMA user_version = 2;
    `),
    );
  }
  if (row.user_version === 1) {
    await db.withTransactionAsync(async () => {
      const rows = await db.getAllAsync<{ id: string; data: string }>('SELECT id, data FROM dives');
      for (const entry of rows) {
        const dive = decodeDive(entry.data);
        if (dive && dive.fields.date == null && Number.isFinite(Date.parse(dive.createdAt))) {
          await db.runAsync('UPDATE dives SET date=? WHERE id=?', sortKey(dive), entry.id);
        }
      }
      await db.execAsync('PRAGMA user_version = 2');
    });
  }
  await db.withTransactionAsync(() => db.execAsync(`
    DROP TABLE IF EXISTS imports;
    CREATE TABLE IF NOT EXISTS computers(key TEXT PRIMARY KEY NOT NULL, info TEXT NOT NULL, fingerprint TEXT, synced TEXT);
    CREATE TABLE IF NOT EXISTS recordings(key TEXT PRIMARY KEY NOT NULL, dive_id TEXT NOT NULL,
      computer_key TEXT, summary TEXT, profile TEXT, source TEXT, raw BLOB);
    CREATE INDEX IF NOT EXISTS recordings_dive ON recordings(dive_id);
    PRAGMA user_version = 3;
  `));
  await db.withTransactionAsync(async()=>{ await linkStaged(db); });
  return db;
}

let connection: ReturnType<typeof open> | undefined;
export function initDatabase() {
  return (connection ??= open().catch((error) => {
    connection = undefined;
    throw error;
  }));
}

type Row={dive_id:string|null; summary:string|null; data:string; created:string};

async function rows(db:SQLiteDatabase,id?:string) {
  return db.getAllAsync<Row>(`SELECT data,created,r.dive_id,r.summary FROM dives d
    LEFT JOIN recordings r ON r.dive_id=d.id
    ${id===undefined?'':'WHERE d.id=?'} ORDER BY date DESC,created DESC,r.rowid`,...(id===undefined?[]:[id]));
}

function decode(entries:Row[]) {
  const dives=new Map<string,Dive>();
  for (const row of entries) {
    const dive=(row.dive_id && dives.get(row.dive_id)) || decodeDive(row.data,row.created);
    if (!dive) continue;
    if (row.summary) dive.computer={...toFields(JSON.parse(row.summary)),...dive.computer};
    dives.set(dive.id,dive);
  }
  return dives;
}

export async function listDives() {
  return [...decode(await rows(await initDatabase())).values()];
}

export async function getDive(id:string) {
  return decode(await rows(await initDatabase(),id)).get(id) ?? null;
}

export async function positions(ids:string[]) {
  const points=new Map<string,NonNullable<ComputerDive['entry_position']>>();
  if (!ids.length) return points;
  const db=await initDatabase();
  const entries=await db.getAllAsync<{dive_id:string; latitude:number|null; longitude:number|null}>(`
    SELECT dive_id,json_extract(summary,'$.entry_position.latitude') AS latitude,
      json_extract(summary,'$.entry_position.longitude') AS longitude
    FROM recordings WHERE dive_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`,JSON.stringify(ids));
  for (const {dive_id,latitude,longitude} of entries) {
    if (typeof latitude==='number' && typeof longitude==='number' && (latitude || longitude) &&
      Math.abs(latitude)<=90 && Math.abs(longitude)<=180 && !points.has(dive_id))
      points.set(dive_id,{latitude,longitude});
  }
  return points;
}

export async function loadDepth(id:string):Promise<import('../../modules/dive-computer').Series|null> {
  const db=await initDatabase();
  const row=await db.getFirstAsync<{depth:string}>(`SELECT json_extract(profile,'$.depth') AS depth
    FROM recordings WHERE dive_id=? AND summary IS NOT NULL AND json_array_length(profile,'$.depth.times')>0
    ORDER BY rowid LIMIT 1`,id);
  return row?JSON.parse(row.depth):null;
}

export async function loadRecordings(id:string) {
  const db=await initDatabase();
  const entries=await db.getAllAsync<{key:string; summary:string; profile:string|null; source:string}>(
    'SELECT key,summary,profile,source FROM recordings WHERE dive_id=? AND summary IS NOT NULL ORDER BY rowid',id);
  return entries.map(({key,summary,profile,source})=>{
    const dive:ComputerDive=JSON.parse(summary);
    if (profile) dive.recordings[0].profile=JSON.parse(profile);
    return {key,dive,source:JSON.parse(source) as DiveSource};
  });
}

export async function fingerprints():Promise<Record<string,string>> {
  const db=await initDatabase();
  const entries=await db.getAllAsync<{key:string; fingerprint:string}>(
    'SELECT key,fingerprint FROM computers WHERE fingerprint IS NOT NULL');
  return Object.fromEntries(entries.map(r=>[r.key,r.fingerprint]));
}

const enqueue=queue();
type Changes=Map<string,Dive|undefined>;
const listeners=new Set<(changes:Changes,captured?:string)=>void>();
const pending=new Map<string,Dive>();

function announce(changes:Changes,captured?:string) {
  listeners.forEach(update=>update(changes,captured));
}

async function insert(db:SQLiteDatabase,dive:Dive) {
  await db.runAsync('INSERT INTO dives(id,date,created,data) VALUES(?,?,?,?)',
    dive.id,sortKey(dive),dive.createdAt,JSON.stringify({...dive,computer:undefined}));
}

export function saveDive(dive:Dive,edit=false) {
  const {id}=dive;
  if (edit) {
    pending.set(id,dive);
    announce(new Map([[id,dive]]));
  }
  return enqueue(async()=>{
    if (!edit) {
      await insert(await initDatabase(),dive);
      announce(new Map([[id,dive]]),id);
      return;
    }
    try {
      // A recording may have joined this dive while the edit was queued.
      const current=await getDive(id);
      if (!current) return;
      const db=await initDatabase();
      await db.runAsync('UPDATE dives SET date=?,data=? WHERE id=?',
        sortKey({...dive,computer:current.computer}),JSON.stringify({...dive,computer:undefined}),id);
    } finally {
      if (pending.get(id)===dive) pending.delete(id);
    }
  });
}

export function deleteDive(id:string) {
  return enqueue(async()=>{
    const db=await initDatabase();
    await db.withTransactionAsync(async()=>{
      await db.runAsync('UPDATE recordings SET summary=NULL,profile=NULL,source=NULL,raw=NULL WHERE dive_id=?',id);
      await db.runAsync('DELETE FROM dives WHERE id=?',id);
    });
    announce(new Map([[id,undefined]]));
  });
}

// A dive can be a million characters, so look each one up instead of searching.
const digits=new Uint8Array(128).fill(255);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/']
  .forEach((char,i)=>{digits[char.charCodeAt(0)]=i;});

function decodeBytes(raw:string) {
  const data=raw.replace(/={1,2}$/,'');
  if (data.length%4===1) throw Error('Invalid base64');
  const bytes=new Uint8Array(Math.floor(data.length*3/4));
  let bits=0, value=0, index=0;
  for (let i=0;i<data.length;i++) {
    const digit=digits[data.charCodeAt(i)] ?? 255;
    if (digit===255) throw Error('Invalid base64');
    value=((value&0xffff)<<6)|digit;
    bits+=6;
    if (bits>=8) {
      bits-=8;
      bytes[index++]=value>>>bits;
    }
  }
  return bytes;
}

export async function saveRecording(computerKey:string|null,{key,dive,raw,source}:DownloadedDive) {
  let saved=false;
  await enqueue(async()=>{
    const db=await initDatabase();
    if (await db.getFirstAsync('SELECT key FROM recordings WHERE key=?',key)) return;
    let summary:string|null=null, profile:string|null=null;
    if (dive) {
      const {profile:samples,...recording}=dive.recordings[0];
      summary=JSON.stringify({...dive,recordings:[recording]});
      if (samples) profile=JSON.stringify(samples);
    }
    await db.runAsync('INSERT INTO recordings(key,dive_id,computer_key,summary,profile,source,raw) VALUES(?,?,?,?,?,?,?)',
      key,'',computerKey,summary,profile,JSON.stringify(source),decodeBytes(raw));
    saved=true;
  });
  return saved;
}

async function linkStaged(db:SQLiteDatabase,changes=new Map<string,Dive>()) {
  const staged=await db.getAllAsync<{key:string; summary:string}>(
    "SELECT key,summary FROM recordings WHERE dive_id='' AND summary IS NOT NULL ORDER BY rowid");
  if (!staged.length) return 0;
  const fresh=staged.map(r=>({key:r.key,dive:JSON.parse(r.summary) as ComputerDive}));
  const prior=[...decode(await rows(db)).values()];
  const linked=new Set(prior.filter(d=>d.computer).map(d=>d.id));
  const matches=matchDives(fresh.map(r=>reading(r.key,r.dive)),prior,linked);
  for (const {key,dive} of fresh) {
    const old=matches.get(key);
    const now=new Date().toISOString();
    const entry={...old ?? {id:randomUUID(),createdAt:now,updatedAt:now,fields:{},transcript:''},computer:toFields(dive)};
    if (old) await db.runAsync('UPDATE dives SET date=? WHERE id=?',sortKey(entry),old.id);
    else await insert(db,entry);
    await db.runAsync('UPDATE recordings SET dive_id=? WHERE key=?',entry.id,key);
    changes.set(entry.id,entry);
  }
  return matches.size;
}

export async function finishImport(result:DownloadResult,keys:string[]) {
  const counts={added:0,merged:0,unreadable:0};
  await enqueue(async()=>{
    const db=await initDatabase();
    const changes=new Map<string,Dive>();
    await db.withTransactionAsync(async()=>{
      counts.merged=await linkStaged(db,changes);
      counts.added=changes.size-counts.merged;
      const wanted=new Set(keys);
      const unread=await db.getAllAsync<{key:string}>("SELECT key FROM recordings WHERE dive_id='' AND raw IS NOT NULL");
      counts.unreadable=unread.filter(r=>wanted.has(r.key)).length;
      const {computer,fingerprint}=result;
      if (computer) {
        const unique=[...wanted];
        let accounted=0;
        for (let i=0;i<unique.length;i+=500) {
          const batch=unique.slice(i,i+500);
          const params=batch.map(()=>'?').join(',');
          const update=await db.runAsync(
            `UPDATE recordings SET computer_key=COALESCE(computer_key,?) WHERE key IN (${params})`,computer.key,...batch);
          accounted+=update.changes;
        }
        if (fingerprint && accounted===wanted.size) {
          await db.runAsync('INSERT OR REPLACE INTO computers(key,info,fingerprint,synced) VALUES(?,?,?,?)',
            computer.key,JSON.stringify(computer),fingerprint,new Date().toISOString());
        }
      }
    });
    for (const [id,dive] of changes) {
      const edit=pending.get(id);
      if (edit) changes.set(id,{...edit,computer:dive.computer});
    }
    if (changes.size) announce(changes,ordered([...changes.values()]).at(-1)?.id);
  });
  return counts;
}

export function useDives() {
  const live=useRef(new Map<string,Dive>());
  const [state,setState]=useState({dives:[] as Dive[],loading:true,error:false,captured:{id:''}});
  useEffect(()=>{
    let active=true;
    const changes:Changes=new Map(pending);
    let loading=true;
    function update(batch:Changes,captured?:string) {
      batch.forEach((d,id)=>{
        const computer=live.current.get(id)?.computer;
        if (d && !d.computer && computer) d={...d,computer};
        if (loading) changes.set(id,d);
        if (d) live.current.set(id,d);
        else live.current.delete(id);
      });
      const dives=[...live.current.values()];
      setState(old=>({...old,dives,captured:captured?{id:captured}:old.captured}));
    }
    listeners.add(update);
    listDives().then(rows=>{
      if (!active) return;
      loading=false;
      live.current=new Map(rows.map(d=>[d.id,d]));
      update(changes);
      changes.clear();
      setState(old=>({...old,loading:false}));
    },()=>{
      if (active) setState(old=>({...old,loading:false,error:true}));
    });
    return ()=>{
      active=false;
      listeners.delete(update);
    };
  },[]);
  return {...state,latest:(id:string)=>live.current.get(id)};
}
