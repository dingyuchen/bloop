export type Availability =
  | 'available'
  | 'deviceNotEligible'
  | 'appleIntelligenceNotEnabled'
  | 'modelNotReady'
  | 'unsupportedOS'
  | 'unknown';

export type DiveType =
  | 'shore'
  | 'boat'
  | 'wreck'
  | 'reef'
  | 'drift'
  | 'night'
  | 'deep'
  | 'cave'
  | 'training'
  | 'other';

type Measurement<U extends string> = { value: number; unit: U };

/** Exactly what the on-device model produced, in the diver's own units. */
export type RawDiveLog = {
  date?: string;
  siteName?: string;
  location?: string;
  diveTypes: DiveType[];
  maxDepth?: Measurement<'meters' | 'feet'>;
  averageDepth?: Measurement<'meters' | 'feet'>;
  durationMinutes?: number;
  startTime?: string;
  waterTemperature?: Measurement<'celsius' | 'fahrenheit'>;
  visibility?: Measurement<'meters' | 'feet'>;
  startPressure?: Measurement<'bar' | 'psi'>;
  endPressure?: Measurement<'bar' | 'psi'>;
  oxygenPercent?: number;
  weight?: Measurement<'kilograms' | 'pounds'>;
  exposureSuit?: string;
  buddies: string[];
  marineLife: string[];
  notes?: string;
};

/** Normalized dive log entry, all quantities in metric. */
export type DiveLogEntry = {
  date?: string;
  siteName?: string;
  location?: string;
  diveTypes: DiveType[];
  maxDepthM?: number;
  averageDepthM?: number;
  durationMinutes?: number;
  startTime?: string;
  waterTempC?: number;
  visibilityM?: number;
  startPressureBar?: number;
  endPressureBar?: number;
  oxygenPercent?: number;
  weightKg?: number;
  exposureSuit?: string;
  buddies: string[];
  marineLife: string[];
  notes?: string;
  sourceText: string;
};
