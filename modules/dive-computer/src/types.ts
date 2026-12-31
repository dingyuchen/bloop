/**
 * Contract between the native dive computer module and the app. Owned by the
 * coordinator: request changes instead of editing this file.
 *
 * A computer's dive is kept in DiveJSON 1.0's shape, names and units
 * (https://divejson.org, spec §5.1 and §6). What libdivecomputer reports and
 * DiveJSON has no member for sits under `extensions.bloop`, so nothing is lost
 * and an export stays valid. Absent means the computer did not record it:
 * never null, 0 or a default.
 */
export type BluetoothState = 'unknown' | 'on' | 'off' | 'unauthorized' | 'unsupported';

/** `id` is the Bluetooth peripheral UUID, `name` a readable model name. */
export type FoundComputer = { id: string; name: string };

/** Milliseconds from the start, strictly increasing, and whole numbers in the channel's own scale. */
export type Series = { times: number[]; values: number[] };
export type Position = { latitude: number; longitude: number };

export type Cylinder = {
  /** Litres of water */
  volume?: number;
  /** bar, derived from samples if omitted by the computer */
  start_pressure?: number;
  /** bar, derived from samples if omitted by the computer */
  end_pressure?: number;
  /** Percent */
  oxygen?: number;
  helium?: number;
  gas_number?: number;
  role?: 'diluent' | 'oxygen';
  usage?: 'parallel';
  extensions?: { bloop: { working_pressure?: number; volume_type?: 'metric' | 'imperial' } };
};

export type ProfileEvent = {
  time: number;
  type?: 'gas_switch' | 'deep_stop' | 'safety_stop' | 'bookmark' | 'ascent_rate' | 'safety_stop_mandatory'
    | 'ceiling_violation' | 'ppo2_high';
  gas_number?: number;
  label?: string;
  /** libdivecomputer's own numbers for the event */
  extensions?: { bloop: { type: number; flags: number; value: number; time?: number } };
};

/** Every sample at the computer's own rate. */
export type Profile = {
  duration: number;
  /** cm */
  depth?: Series;
  ceiling?: Series;
  /** 0.01 °C */
  temperature?: Series;
  /** 0.1 bar */
  pressures?: (Series & { gas_number: number })[];
  heart_rate?: Series;
  /** Seconds */
  ndl?: Series;
  tts?: Series;
  /** 0.01 bar */
  ppo2?: Series;
  /** 0.1 % */
  cns?: Series;
  events?: ProfileEvent[];
  extensions?: { bloop: {
    /** 0.01 bar */
    setpoint?: Series;
    ppo2_sensors?: (Series & { sensor: number })[];
    /** The stop shown, where it changed. Depth in cm, duration in seconds. */
    stops?: { time: number; kind: 'deco' | 'safety' | 'deep'; depth: number; duration: number }[];
    /** Remaining bottom time, minutes */
    rbt?: Series;
    /** Degrees */
    bearing?: Series;
    track?: (Position & { time: number; altitude?: number })[];
  } };
};

export type Recording = {
  device?: { brand?: string; model?: string; serial?: string; firmware?: string };
  mode?: 'open_circuit' | 'closed_circuit' | 'semi_closed' | 'gauge' | 'freedive';
  deco_model?: { algorithm?: 'buhlmann' | 'rgbm'; name?: string; gf_low?: number; gf_high?: number; conservatism?: number };
  salinity?: 'fresh' | 'en13319' | 'salt';
  /** bar */
  surface_pressure?: number;
  profile?: Profile;
  extensions?: { bloop: {
    /** °C */
    temperature_surface?: number;
    /** °C, derived from samples if omitted by the computer */
    temperature_minimum?: number;
    temperature_maximum?: number;
    /** kg/m³ */
    density?: number;
    /** bar, when outside what surface_pressure allows */
    atmospheric?: number;
    /** bar */
    ppo2_max?: number;
    /** Metres, from the entry position */
    altitude?: number;
  } };
};

/** One dive as one computer recorded it: a DiveJSON Dive without its uuid. */
export type ComputerDive = {
  /** The computer's wall clock, with an offset only when the computer stated one */
  started_at: string;
  /** Seconds */
  submerged_time?: number;
  /** Metres */
  max_depth?: number;
  /** Metres, derived from samples if omitted by the computer */
  avg_depth?: number;
  entry_position?: Position;
  exit_position?: Position;
  cylinders?: Cylinder[];
  recordings: [Recording];
};

/** Everything needed to read `raw` again with a later libdivecomputer. */
export type DiveSource = {
  vendor: string;
  product: string;
  model: number;
  /** Hex */
  fingerprint?: string;
  /** Some computers date dives by counting from this pair. */
  clock?: { devtime: number; systime: number };
  libdivecomputer: string;
};

export type DownloadedDive = {
  /** Same computer and same dive always give the same key. */
  key: string;
  source: DiveSource;
  /** The dive's original bytes, base64 */
  raw: string;
  /** Absent when this version could not read the bytes. Keep `raw` anyway. */
  dive?: ComputerDive;
};

export type ComputerInfo = {
  /** Stable for one physical computer */
  key: string;
  vendor: string;
  product: string;
  model: number;
  serial?: string;
  firmware?: string;
};

/**
 * - busy: another app (usually the maker's own) is using the computer
 * - interrupted: the link dropped part way, the rest are still on the computer
 * - connectFailed: never got as far as reading dives
 */
export type DownloadOutcome =
  | 'completed' | 'noNewDives' | 'cancelled' | 'busy' | 'interrupted' | 'connectFailed' | 'failed';

export type DownloadResult = {
  outcome: DownloadOutcome;
  computer?: ComputerInfo;
  /**
   * The newest dive's fingerprint, only when every new dive was delivered.
   * Store it with the dives; pass it next time to get only newer ones.
   */
  fingerprint?: string;
};

export type DiveComputerEvents = {
  bluetooth: (event: { state: BluetoothState }) => void;
  /** The whole list so far, not only the new one */
  devices: (event: { devices: FoundComputer[] }) => void;
  /** `fraction` is 0 to 1, absent until the computer reports a total */
  progress: (event: { phase: 'connecting' | 'downloading'; fraction?: number; dives: number }) => void;
  /** Each dive as it arrives, newest first. All are sent before the download resolves. */
  dive: (event: DownloadedDive) => void;
};
