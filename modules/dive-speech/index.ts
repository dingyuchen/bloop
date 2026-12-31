import speech, { type SpeechEvents, type SpeechOptions } from './src/DiveSpeechModule';

export type { SpeechAvailability, SpeechEvents, SpeechOptions, SpeechState } from './src/DiveSpeechModule';

export const getSpeechAvailability = () => speech.getSpeechAvailability();
/** Downloads Apple's speech files if they are missing. Rejects without a connection. */
export const prepareSpeech = () => speech.prepareSpeech();
export const requestSpeechPermission = () => speech.requestSpeechPermission();
export const startSpeech = (options: SpeechOptions = {}) =>
  speech.startSpeech(options.locale ?? null, options.contextualStrings ?? []);
export const stopSpeech = () => speech.stopSpeech();
export const cancelSpeech = () => speech.cancelSpeech();
export const addSpeechListener = <K extends keyof SpeechEvents>(event: K, cb: SpeechEvents[K]) =>
  speech.addListener(event, cb);
