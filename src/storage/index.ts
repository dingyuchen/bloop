import { openDatabaseAsync } from 'expo-sqlite';
import { useEffect, useState, useRef } from 'react';
import type { Dive } from '../capture/contracts';
import { decodeDive, sortKey } from './row';

import { queue } from '../logbook/book';

async function open() {
  const db = await openDatabaseAsync('bloop.db');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!row || row.user_version > 2) throw new Error('Unsupported logbook version');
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
  return db;
}

let connection: ReturnType<typeof open> | undefined;
export function initDatabase() {
  return (connection ??= open().catch((error) => {
    connection = undefined;
    throw error;
  }));
}

export async function listDives(): Promise<Dive[]> {
  const db = await initDatabase();
  const rows = await db.getAllAsync<{ data: string; created:string }>(
    'SELECT data, created FROM dives ORDER BY date DESC, created DESC',
  );
  return rows.map((row) => decodeDive(row.data,row.created)).filter((dive) => dive !== null);
}

export async function getDive(id: string) {
  const db = await initDatabase();
  const row = await db.getFirstAsync<{ data: string; created:string }>('SELECT data, created FROM dives WHERE id=?', id);
  return row ? decodeDive(row.data,row.created) : null;
}

const enqueue = queue();
const listeners = new Set<(id: string, dive?: Dive, captured?: boolean) => void>();
const pending = new Map<string,Dive>();
export function saveDive(dive: Dive, edit = false) {
  if (edit) {
    pending.set(dive.id, dive);
    listeners.forEach(update => update(dive.id, dive));
  }
  return enqueue(async () => {
    await write(dive);
    if (pending.get(dive.id) === dive) pending.delete(dive.id);
    if (!edit) listeners.forEach(update => update(dive.id, dive, true));
  });
}

async function write(dive: Dive) {
  const db = await initDatabase();
  await db.runAsync(
    `INSERT INTO dives(id,date,created,data) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET date=excluded.date, data=excluded.data`,
    dive.id,
    sortKey(dive),
    dive.createdAt,
    JSON.stringify(dive),
  );

}

export function deleteDive(id: string) {
  return enqueue(async () => {
    const db = await initDatabase();
    await db.runAsync('DELETE FROM dives WHERE id=?', id);
    pending.delete(id);
    listeners.forEach(update => update(id));
  });
}

export function useDives() {
  const live = useRef(new Map<string,Dive>());
  const [state, setState] = useState({
    dives: [] as Dive[], loading: true, error: false, captured: '',
  });
  useEffect(() => {
    let active = true;
    const changes = new Map<string,Dive | undefined>(pending);
    function update(id: string, dive?: Dive, captured?: boolean) {
      if (dive) live.current.set(id,dive);
      else live.current.delete(id);
      changes.set(id,dive);
      setState(old => {
        const dives = old.dives.filter(d => d.id !== id);
        if (dive) dives.push(dive);
        return {...old, dives, captured: captured ? id : old.captured};
      });
    }
    listeners.add(update);
    listDives().then(rows => {
      if (!active) return;
      const dives = rows.filter(d => !changes.has(d.id));
      changes.forEach(d => { if (d) dives.push(d); });
      live.current=new Map(dives.map(d=>[d.id,d]));
      changes.clear();
      setState(old => ({...old,dives,loading:false}));
    }, () => {
      if (active) setState(old => ({...old,loading:false,error:true}));
    });
    return () => {
      active = false;
      listeners.delete(update);
    };
  }, []);
  return {...state, latest:(id:string)=>live.current.get(id)};
}
