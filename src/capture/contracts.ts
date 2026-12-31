/**
 * Shared contracts between the capture subsystems. Owned by the coordinator:
 * request changes instead of editing this file.
 */
import type { SharedValue } from 'react-native-reanimated';

// ---------------------------------------------------------------- dive data

export type LengthUnit = 'meters' | 'feet';
export type TemperatureUnit = 'celsius' | 'fahrenheit';
export type PressureUnit = 'bar' | 'psi';
export type WeightUnit = 'kilograms' | 'pounds';
export type Measurement<U extends string> = { value: number; unit: U };

export type DiveType =
  | 'shore' | 'boat' | 'wreck' | 'reef' | 'drift' | 'night' | 'deep' | 'cave' | 'training' | 'other';

/** Values stay in the units the diver used. Convert to metric only when comparing dives. */
export type DiveFields = {
  /** YYYY-MM-DD, local */
  date: string;
  /** HH:mm, 24-hour, local */
  startTime: string;
  siteName: string;
  location: string;
  diveTypes: DiveType[];
  maxDepth: Measurement<LengthUnit>;
  averageDepth: Measurement<LengthUnit>;
  durationMinutes: number;
  waterTemperature: Measurement<TemperatureUnit>;
  visibility: Measurement<LengthUnit>;
  startPressure: Measurement<PressureUnit>;
  endPressure: Measurement<PressureUnit>;
  oxygenPercent: number;
  weight: Measurement<WeightUnit>;
  exposureSuit: string;
  buddies: string[];
  marineLife: string[];
  notes: string;
};

export type FieldId = keyof DiveFields;
export type DiveDraft = Partial<DiveFields>;

export type Dive = {
  id: string;
  /** ISO timestamps */
  createdAt: string;
  updatedAt: string;
  /** Only what the diver said or typed. Import never writes here. */
  fields: DiveDraft;
  /** What dive computers recorded, derived from the recordings table and never saved with the dive. */
  computer?: DiveDraft;
  transcript: string;
};

// --------------------------------------------------------------- transcript

export type TranscriptWord = {
  /** Unique in the session: `${phraseId}:${index}` */
  id: string;
  /** Includes attached punctuation, no surrounding whitespace */
  text: string;
};

/**
 * One recogniser segment. While `isFinal` is false, later events with the same id
 * replace the whole phrase. After `isFinal` it never changes again.
 */
export type TranscriptPhrase = {
  id: string;
  text: string;
  words: TranscriptWord[];
  isFinal: boolean;
};

// --------------------------------------------------------------- extraction

/** A fact found in one final phrase. List fields carry one item per patch. */
export type FieldPatch = {
  [K in FieldId]: {
    field: K;
    value: DiveFields[K] extends (infer Item)[] ? Item : DiveFields[K];
    /** Words that produced the value, in order. Empty when they could not be located. */
    wordIds: string[];
    phraseId: string;
  };
}[FieldId];

// ------------------------------------------------------------------ effects

/** Coordinates are points relative to the capture screen's root view. */
export type Rect = { x: number; y: number; width: number; height: number };

export type FlightText = {
  text: string;
  rect: Rect;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700';
  lineHeight: number;
  letterSpacing: number;
  /** Colour of the real text above the waterline. Defaults to the ink colour. */
  color?: string;
};

export type Flight = {
  id: string;
  source: FlightText;
  target: FlightText;
  /** Drop reaches the field (~70%): a corrected field hides its old value here. */
  onArrive?: () => void;
  /** Glyphs have fully resolved: show the real field text now. Always called exactly once. */
  onLand: () => void;
};

export type BubbleOverlayHandle = {
  launch(flight: Flight): void;
  /** Land every active flight immediately (calls the callbacks). */
  flush(): void;
};

/** Both canvases must receive the same shared values so the waterline matches. */
export type WaterlineProps = {
  /** y of the still waterline, in points from the top of the root view */
  waterLevel: SharedValue<number>;
  /** Wave amplitude multiplier, ~0.5 calm to ~2 loud speech */
  amplitude: SharedValue<number>;
  /** Seconds, monotonically increasing */
  time: SharedValue<number>;
};
