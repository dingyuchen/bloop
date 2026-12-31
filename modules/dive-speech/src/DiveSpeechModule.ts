import { NativeModule, requireNativeModule } from 'expo';
import type { TranscriptPhrase } from '../../../src/capture/contracts';

export type SpeechAvailability =
  | 'available'
  | 'needsDownload'
  | 'unsupportedLocale'
  | 'unsupportedOS'
  | 'unavailable';

export type SpeechOptions = { locale?: string; contextualStrings?: string[] };
export type SpeechState = 'idle' | 'preparing' | 'downloading' | 'listening' | 'stopping';
export type SpeechEvents = {
  transcript: (phrase: TranscriptPhrase) => void;
  level: (event: { level: number }) => void;
  state: (event: { state: SpeechState; progress?: number }) => void;
  error: (event: { code: string; message: string }) => void;
};

declare class DiveSpeechModule extends NativeModule<SpeechEvents> {
  getSpeechAvailability(): Promise<SpeechAvailability>;
  prepareSpeech(): Promise<void>;
  requestSpeechPermission(): Promise<'granted' | 'denied'>;
  startSpeech(locale: string | null, context: string[]): Promise<void>;
  stopSpeech(): Promise<void>;
  cancelSpeech(): Promise<void>;
}

export default requireNativeModule<DiveSpeechModule>('DiveSpeech');
