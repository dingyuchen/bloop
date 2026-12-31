import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Alert, AppState, Keyboard } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { extractPhrase, getAvailability, prewarm } from '../../modules/dive-log-extractor';
import * as speech from '../../modules/dive-speech';
import { getSiteMatcher, pastSites } from '../sites';
import { pendingSites, type Suggestions } from '../sites/mention';
import { listDives, saveDive } from '../storage';
import type { DiveDraft, FieldId, FieldPatch, TranscriptPhrase } from './contracts';
import { createExtractor } from './extraction';
import { applyPatch } from './extraction/draft';
import { recordPhrase, phrase, playDemo, sessionReducer, type transcriptDisplay } from './session';

export type AnimatePatch = (patch: FieldPatch, before: DiveDraft, after: DiveDraft) => void;

function home() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function useCaptureSession(demo: boolean, animate: AnimatePatch, display: ReturnType<typeof transcriptDisplay>) {
  const [phase, dispatch] = useReducer(sessionReducer, 'preparing');
  const [suggestions, setSuggestions] = useState<Suggestions>();
  const [draft, setDraft] = useState<DiveDraft>({});
  const current = useRef<DiveDraft>({});
  const locked = useRef(new Set<FieldId>());
  const transcript = useRef(new Map<string, TranscriptPhrase>());
  const [hasTranscript, setHasTranscript] = useState(false);
  const [typing, setTyping] = useState(false);
  const [status, setStatus] = useState(demo ? 'Listening' : 'Preparing…');
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState('');
  const amplitude = useSharedValue(0.5);
  const commands = useRef<{ retry(): void; type(): void; submit(text: string): void; finish(text?: string): void } | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let alive = true, finishing = false, mic = !demo, started = false, accepting = true;
    let stopDemo: (() => void) | undefined;
    let serial = 0, retryable = false, permissionDenied = false;
    const fallback = () => {
      if (alive && accepting) setNotice('Using basic recognition. Check details before saving.');
    };
    if (getAvailability() === 'available') void prewarm().catch(fallback);
    else fallback();
    const context = { past: [] as ReturnType<typeof pastSites> };
    void listDives().then(dives => { context.past = pastSites(dives); }).catch(() => {});
    let matcher: ReturnType<typeof getSiteMatcher>;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => { matcher = getSiteMatcher(); });
    });
    const extractor = createExtractor({
      context,
      matcher: () => matcher,
      onSuggestions: value => {
        if (alive && accepting && !locked.current.has('siteName')) setSuggestions(value);
      },
      today: new Date(),
      model: async (...args) => getAvailability() === 'available' ? extractPhrase(...args) : {},
      getDraft: () => current.current,
      onPatches(patches) {
        if (!alive || !accepting) return;
        for (const patch of patches) {
          const before = current.current;
          const result = applyPatch(before, patch, locked.current);
          if (!result.changed) continue;
          if (patch.field === 'location' && !patches.some(p => p.field === 'siteName'))
            setSuggestions(old => old && { ...old, location: undefined });
          current.current = result.draft;
          setDraft(result.draft);
          animate(patch, before, result.draft);
        }
      },
      onError: fallback,
      onTiming: ms => { if (__DEV__) console.debug('Extraction ms', ms); },
    });
    function push(part: TranscriptPhrase) {
      const all = transcript.current;
      const hadTranscript = all.size > 0;
      if (!alive || !accepting || !recordPhrase(all, part)) return;
      if (demo && !part.isFinal) amplitude.value = withTiming(1.3, { duration: 150 });
      display.update(Array.from(all.values()));
      if (hadTranscript !== (all.size > 0)) setHasTranscript(all.size > 0);
      if (part.isFinal && part.words.length && part.text.trim()) extractor.push(part);
    }
    function finalize() {
      for (const part of transcript.current.values()) {
        if (!part.isFinal) push({ ...part, isFinal: true });
      }
    }
    function submit(text: string) {
      if (text.trim()) push(phrase('typed-' + serial++, text.trim(), true));
    }
    function cancelMic() {
      if (mic && started) void speech.cancelSpeech().catch(() => {});
      mic = false;
      amplitude.value = withTiming(0.5);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function finish(text = '') {
      if (!alive || finishing) return;
      finishing = true;
      dispatch('finish');
      Keyboard.dismiss();
      stopDemo?.();
      if (mic && started) {
        try { await speech.stopSpeech(); }
        catch { cancelMic(); if (alive) setNotice('Speech stopped early. Check the last phrase.'); }
      }
      if (!alive) return;
      mic = false;
      amplitude.value = withTiming(0.5);
      finalize();
      submit(text);
      try {
        await Promise.race([extractor.idle(), new Promise((_, reject) => {
          timer = setTimeout(reject, 5000);
        })]);
      } catch {
        if (alive) setNotice('Some details may be missing. Check before saving.');
      } finally {
        clearTimeout(timer);
        accepting = false;
        if (alive) {
          extractor.cancel();
          dispatch('review');
        }
      }
    }
    function retry() {
      if (!alive || !retryable || finishing) return;
      retryable = permissionDenied = false;
      mic = true;
      started = false;
      setDenied(false);
      setStatus('Preparing…');
      dispatch('retry');
      void start().catch(() => fail('Unable to start speech recognition.'));
    }
    commands.current = {
      retry,
      type() {
        if (finishing) return;
        retryable = permissionDenied = false;
        stopDemo?.();
        cancelMic();
        finalize();
        setTyping(true);
        setDenied(false);
        dispatch('ready');
      }, submit, finish,
    };
    function fail(message: string, permission = false) {
      if (!alive || !mic || finishing) return;
      cancelMic();
      finalize();
      retryable = true;
      permissionDenied = permission;
      setDenied(permission);
      setStatus(message);
      dispatch('fail');
    }
    const listeners = demo ? [] : [
      speech.addSpeechListener('transcript', part => { if (mic) push(part); }),
      speech.addSpeechListener('level', ({ level }) => {
        if (mic) amplitude.value = withTiming(0.5 + 1.5 * Math.min(1, Math.max(0, level)), { duration: 100 });
      }),
      speech.addSpeechListener('state', ({ state, progress }) => {
        if (mic && state === 'downloading') setStatus('Downloading language' +
          (progress == null ? '…' : ' ' + Math.round(progress * 100) + '%'));
      }),
      speech.addSpeechListener('error', ({ message }) => {
        if (!alive || !mic || finishing) return;
        fail(message);
      }),
    ];
    async function start() {
      const available = await speech.getSpeechAvailability();
      if (!alive || !mic || finishing) return;
      if (available !== 'available' && available !== 'needsDownload') return fail('Speech unavailable on this device.');
      const permission = await speech.requestSpeechPermission();
      if (!alive || !mic || finishing) return;
      if (permission === 'denied') return fail('Allow microphone and speech access to dictate.', true);
      started = true;
      await speech.startSpeech({ contextualStrings: ['nitrox', 'bar', 'psi', 'wetsuit', 'wrasse'] });
      if (!alive || !mic || finishing) return;
      setStatus('Listening');
      dispatch('ready');
    }
    if (demo) {
      dispatch('ready');
      stopDemo = playDemo(push, finish);
    } else void start().catch(() => fail('Unable to start speech recognition.'));
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active' && permissionDenied) retry();
      if (state === 'background' && (mic || demo)) void finish();
    });
    return () => {
      cancelAnimationFrame(frame);
      alive = false;
      clearTimeout(timer);
      commands.current = null;
      listeners.forEach(listener => listener.remove());
      appState.remove();
      stopDemo?.();
      cancelMic();
      extractor.cancel();
    };
  }, [demo, animate, amplitude, display]);

  function beginEdit(field: FieldId) { locked.current.add(field); }
  function change(field: FieldId, value: DiveDraft[FieldId], location?: string) {
    if (field === 'siteName') setSuggestions(undefined);
    if (field === 'location') setSuggestions(old => old && { ...old, location: undefined });
    if (location && !locked.current.has('location')) change('location', location);
    beginEdit(field);
    const next = { ...current.current, [field]: value };
    if (value === undefined) delete next[field];
    current.current = next;
    setDraft(next);
  }
  function close(input: string) {
    if (saving.current) return;
    if (!input.trim() && !transcript.current.size && !Object.keys(current.current).length) return home();
    Alert.alert('Discard this dive?', 'Your transcript and changes will be lost.', [
      { text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: home },
    ]);
  }
  async function save() {
    if (phase !== 'reviewing' || saving.current) return;
    saving.current = true;
    dispatch('save');
    const id = randomUUID();
    if (suggestions) pendingSites.set(id, suggestions);
    try {
      const now = new Date().toISOString();
      await saveDive({ id, createdAt: now, updatedAt: now, fields: current.current,
        transcript: Array.from(transcript.current.values(), part => part.text).join(' ') });
      if (commands.current) home();
    } catch {
      pendingSites.delete(id);
      if (!commands.current) return;
      saving.current = false;
      dispatch('saveFailed');
      Alert.alert('Couldn’t save dive', 'Your changes are still here. Please try again.');
    }
  }
  return { phase, suggestions, draft, hasTranscript, typing, status, denied, notice, amplitude, commands, beginEdit, change, close, save };
}
