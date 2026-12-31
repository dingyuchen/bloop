import type { BluetoothState, DownloadedDive, DiveComputerEvents, DownloadOutcome, DownloadResult, FoundComputer } from '../../modules/dive-computer';

type Progress=Parameters<DiveComputerEvents['progress']>[0];
type Counts={added:number; merged:number; unreadable?:number};
export type State =
  | {phase:'searching'; devices:FoundComputer[]}
  | {phase:'off'|'unauthorized'|'unsupported'|'saving'|'cancelling'}
  | Progress
  | {phase:'result'; message:string; retry:boolean};

export type Computer={
  scan(events:DiveComputerEvents):Promise<void>;
  stopScan():Promise<void>;
  downloadDives(id:string,fingerprints:Record<string,string>):Promise<DownloadResult>;
  cancelDownload():Promise<void>;
};

const messages={
  completed:'',
  noNewDives:'',
  cancelled:'Download cancelled. Try again to finish.',
  busy:'The computer is busy. Close the maker’s app and try again.',
  interrupted:'Connection lost. Keep the computer nearby and try again for the rest.',
  connectFailed:'Couldn’t connect. Check Bluetooth on the computer and try again.',
  failed:'Download failed. Restart the computer and try again.',
};

export function describe({added,merged,unreadable}:Counts, outcome:DownloadOutcome) {
  const parts:string[]=[];
  if (added) parts.push(added+(added===1?' dive':' dives')+' added.');
  if (merged) parts.push(merged+(added?'':merged===1?' dive':' dives')+' matched '+
    (merged===1?'a dive':'dives')+' you had already logged.');
  if (unreadable) parts.push("Some dives couldn’t be read. They’re saved and will appear once the app can read them.");
  if (messages[outcome]) parts.push(messages[outcome]);
  return parts.join(' ') || 'No new dives found.';
}

// The phone has one Bluetooth link. A screen opened again waits here until the
// last download has disconnected, finished saving its dives.
let last:Promise<void>=Promise.resolve();

export function session(computer:Computer, store:{
  saveRecording(key:string|null,dive:DownloadedDive):Promise<boolean>;
  fingerprints():Promise<Record<string,string>>;
  finishImport(result:DownloadResult,keys:string[]):Promise<Counts>;
}, show:(state:State)=>void) {
  let receive:(d:DownloadedDive)=>void=()=>{};
  let done=Promise.resolve();
  let bluetooth:BluetoothState='unknown', devices:FoundComputer[]=[];
  let scanning=false, downloading=false, cancelled=false, closed=false;
  function update(state:State) {
    if (!closed) show(state);
  }
  function result(message:string,retry=true) {
    update({phase:'result',message,retry});
  }
  function stop() {
    if (!scanning) return;
    scanning=false;
    void computer.stopScan().catch(()=>{});
  }
  function cancel() {
    if (!downloading || cancelled) return;
    cancelled=true;
    update({phase:'cancelling'});
    void computer.cancelDownload().catch(()=>{});
  }
  function search() {
    if (!scanning) return;
    update(bluetooth==='on'||bluetooth==='unknown'?{phase:'searching',devices}:{phase:bluetooth});
  }
  async function scan() {
    if (closed || scanning || downloading) return;
    scanning=true;
    bluetooth='unknown';
    devices=[];
    search();
    await last;
    if (!scanning) return;
    try {
      await computer.scan({
        bluetooth:({state})=>{
          bluetooth=state;
          if (state!=='on') devices=[];
          search();
        },
        devices:event=>{
          devices=event.devices;
          search();
        },
        dive:d=>receive(d),
        progress:event=>{if (downloading && !cancelled) update(event);},
      });
    } catch {
      if (!scanning) return;
      stop();
      result('Couldn’t search for computers. Check Bluetooth and try again.');
    }
  }
  function download(id:string) {
    if (!scanning || closed) return Promise.resolve();
    return last=done=transfer(id);
  }
  async function transfer(id:string) {
    stop();
    downloading=true;
    cancelled=false;
    update({phase:'connecting',dives:0});
    const keys:string[]=[];
    const saves:Promise<void>[]=[];
    let failed=false;
    const error='Couldn’t save your dives. Check free space and try again.';
    receive=d=>{
      // The stable computer key arrives only after disconnect.
      saves.push(store.saveRecording(null,d).then(()=>{
        keys.push(d.key);
      }).catch(()=>{
        failed=true;
        cancel();
      }));
    };
    let received:DownloadResult={outcome:'failed'};
    try {
      const previous=await store.fingerprints();
      received=cancelled?{outcome:'cancelled'}:await computer.downloadDives(id,previous);
    } catch {
      // Still finish any saves made before a rejected download.
    }
    receive=()=>{};
    downloading=false;
    update({phase:'saving'});
    await Promise.all(saves);
    try {
      const counts=await store.finishImport(failed?{...received,fingerprint:undefined}:received,keys);
      const {outcome}=received;
      if (failed) return result(error);
      result(describe(counts,outcome),outcome!=='completed' && outcome!=='noNewDives');
    } catch {
      result(error);
    }
  }
  return {scan,download,cancel,close(){closed=true; stop(); cancel(); return done;}};
}

export function demoComputer():Computer {
  let events:DiveComputerEvents;
  let cancelled=false;
  const pause=()=>new Promise(resolve=>setTimeout(resolve,600));
  return {
    async scan(listener) {
      events=listener;
      await pause();
      events.devices({devices:[{id:'demo',name:'Demo computer'}]});
    },
    async stopScan(){},

    async cancelDownload(){cancelled=true;},
    async downloadDives(){
      cancelled=false;
      const computer={key:'demo',vendor:'Bloop',product:'Demo',model:1};
      await pause();
      for (let i=0;i<3 && !cancelled;i++) {
        events.progress({phase:'downloading',fraction:i/3,dives:i});
        await pause();
        if (cancelled) break;
        const times=Array.from({length:301},(_,n)=>n*8000);
        const max=20-i;
        const values=times.map((_,n)=>Math.round(100*Math.min(
          n*0.8,max-1+Math.cos(n/15),Math.max(5,(270-n)*0.55),(300-n)*0.5)));
        const first=values.findIndex(d=>d>100);
        const last=values.length-1-values.slice().reverse().findIndex(d=>d>100);
        const depths=values.slice(first,last+1);
        const area=depths.reduce((sum,d,n)=>n?sum+(depths[n-1]+d)/2:sum,0);
        const dive={started_at:'2025-06-1'+(2-i)+'T09:15:00',submerged_time:2400,
          max_depth:Math.max(...values)/100,avg_depth:Math.round(area/(last-first))/100};
        const profile:import('../../modules/dive-computer').Profile={duration:2400000,depth:{times,values}};
        const recording:import('../../modules/dive-computer').Recording={profile};
        const cylinders:import('../../modules/dive-computer').Cylinder[]=[];
        if (i<2) {
          profile.temperature={times,values:values.map(d=>2800-Math.round(d/8))};
          profile.pressures=[{gas_number:1,times,values:times.map((_,n)=>2000-Math.round(n*4.6))}];
          recording.extensions={bloop:{temperature_minimum:Math.min(...profile.temperature.values.slice(first,last+1))/100}};
          const pressure=profile.pressures[0].values;
          cylinders.push({gas_number:1,start_pressure:pressure[first]/10,end_pressure:pressure[last]/10});
          profile.ndl={times,values:times.map((_,n)=>Math.max(0,Math.abs(175-n)*12-120))};
          if (!i) {
            profile.ndl.values=profile.ndl.values.map(v=>v+480);
            profile.events=[{type:'safety_stop',time:times[261]}];
            profile.extensions={bloop:{stops:[{kind:'safety',time:times[261],depth:500,duration:180}]}};
          } else {
            profile.events=[{type:'gas_switch',gas_number:2,label:'EAN50',time:times[145]}];
            profile.ceiling={times,values:times.map((_,n)=>n>=165 && n<=185?300:0)};
          }
        }
        events.dive({key:'demo-'+i,source:{vendor:computer.vendor,product:computer.product,model:1,libdivecomputer:'demo'},
          raw:['AA==','AQ==','Ag=='][i],dive:{...dive,...(cylinders.length?{cylinders}:{}),recordings:[recording]}});
      }
      return {computer,outcome:cancelled?'cancelled':'completed'};
    },
  };
}
