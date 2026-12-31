import computer from './src/DiveComputerModule';
import type { DiveComputerEvents, DiveSource } from './src/types';

export type * from './src/types';

/** The first call makes iOS ask for Bluetooth permission. */
export const startScan = () => computer.startScan();
export const stopScan = () => computer.stopScan();
/**
 * One at a time. Dives arrive as `dive` events. Resolves for every outcome, once
 * the computer is disconnected. `fingerprints` maps ComputerInfo.key to the last
 * stored fingerprint.
 */
export const downloadDives = (id: string, fingerprints: Record<string, string>) =>
  computer.downloadDives(id, fingerprints);
/** The running download resolves as `cancelled`. */
export const cancelDownload = () => computer.cancelDownload();
/** Reads stored bytes again. Rejects when they cannot be read. */
export const parseDive = (raw: string, source: DiveSource) => computer.parseDive(raw, source);
export const addComputerListener = <K extends keyof DiveComputerEvents>(event: K, cb: DiveComputerEvents[K]) =>
  computer.addListener(event, cb);
