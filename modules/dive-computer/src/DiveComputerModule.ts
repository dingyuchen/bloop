import { NativeModule, requireNativeModule } from 'expo';
import type { ComputerDive, DiveComputerEvents, DiveSource, DownloadResult } from './types';

declare class DiveComputerModule extends NativeModule<DiveComputerEvents> {
  startScan(): Promise<void>;
  stopScan(): Promise<void>;
  downloadDives(id: string, fingerprints: Record<string, string>): Promise<DownloadResult>;
  parseDive(raw: string, source: DiveSource): Promise<ComputerDive>;
  cancelDownload(): Promise<void>;
}

export default requireNativeModule<DiveComputerModule>('DiveComputer');
