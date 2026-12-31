import { NativeModule, requireNativeModule } from 'expo';

import type { Availability, RawDiveLog } from './types';

declare class DiveLogExtractorModule extends NativeModule {
  getAvailability(): Availability;
  prewarm(): Promise<void>;
  extractAsync(text: string, today: string, previous: string, fields: string): Promise<RawDiveLog>;
}

export default requireNativeModule<DiveLogExtractorModule>('DiveLogExtractor');
