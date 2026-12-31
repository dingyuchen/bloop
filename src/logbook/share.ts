import { ActionSheetIOS, Alert } from 'react-native';
import type { Dive } from '../capture/contracts';
import { exportDives } from '../export';

export function share(dives:Dive[],progress?:(value:number|undefined)=>void) {
  ActionSheetIOS.showActionSheetWithOptions({
    options:['DiveJSON (everything)','UDDF (Subsurface, MacDive and others)','Cancel'],cancelButtonIndex:2,
  },async i=>{
    if (i!==0 && i!==1) return;
    progress?.(0);
    try {
      const skipped=await exportDives(i===0?'divejson':'uddf',dives,progress);
      if(skipped) Alert.alert(skipped===1 ? '1 dive was left out because it had no date.' :
        skipped+' dives were left out because they had no dates.');
    } catch {
      Alert.alert('Couldn’t export your dives.','Check free space and try again.');
    } finally {
      progress?.(undefined);
    }
  });
}
