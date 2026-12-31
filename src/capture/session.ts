import type { TranscriptPhrase } from './contracts';

export type Phase = 'preparing' | 'listening' | 'finishing' | 'reviewing' | 'saving' | 'error';
type Action = 'retry' | 'ready' | 'fail' | 'finish' | 'review' | 'save' | 'saveFailed';
const transitions: Record<Phase, Partial<Record<Action, Phase>>> = {
  preparing: { ready: 'listening', fail: 'error', finish: 'finishing' },
  listening: { fail: 'error', finish: 'finishing' },
  error: { retry: 'preparing', ready: 'listening', finish: 'finishing' },
  finishing: { review: 'reviewing' },
  reviewing: { save: 'saving' },
  saving: { saveFailed: 'reviewing' },
};

export function sessionReducer(phase: Phase, action: Action): Phase {
  return transitions[phase][action] ?? phase;
}

export function phrase(id: string, text: string, isFinal: boolean): TranscriptPhrase {
  return { id, text, isFinal, words: (text.match(/\S+/g) ?? []).map((text, i) => ({ text, id: id + ':' + i })) };
}

export function playDemo(push: (part: TranscriptPhrase) => void, finish: () => void) {
  const script = [
    'So yesterday we dove Blue Corner in Palau with Kenji.',
    'Dropped in around 8:30, max depth 92 feet, 48 minutes.',
    'Water was 84, vis maybe 80 feet.',
    'Nitrox 32, started with 3000, came up with 700.',
    'Saw reef sharks, a napoleon wrasse and a turtle.',
    'Actually, max depth was 95.',
    'Strong current on the hook.',
  ];
  let time = 500;
  const timers: ReturnType<typeof setTimeout>[] = [];
  script.forEach((line, index) => {
    const id = 'demo' + index;
    const words = line.split(' ');
    words.forEach((word, i) => {
      timers.push(setTimeout(() => push(phrase(id, words.slice(0, i + 1).join(' '), false)), time));
      time += 150 + word.length * 17;
    });
    timers.push(setTimeout(() => push(phrase(id, line, true)), time + 180));
    time += 850;
  });
  timers.push(setTimeout(finish, time + 900));
  return () => timers.forEach(timer => clearTimeout(timer));
}

export function recordPhrase(all: Map<string, TranscriptPhrase>, part: TranscriptPhrase) {
  if (part.isFinal && !part.words.length) return all.delete(part.id);
  if (all.get(part.id)?.isFinal) return false;
  all.set(part.id, part);
  return true;
}

// Keep recognition running while the source glyphs detach from the transcript.
export function transcriptDisplay() {
  let recent: TranscriptPhrase[] = [];
  let snapshot = { recent, consumed: new Set<string>() };
  const listeners = new Set<() => void>();
  let holds = 0;
  function publish() {
    const ids = new Set(recent.flatMap(part => part.words.map(word => word.id)));
    snapshot = { recent, consumed: new Set([...snapshot.consumed].filter(id => ids.has(id))) };
    listeners.forEach(listener => listener());
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => snapshot,
    update(parts: TranscriptPhrase[]) {
      recent = parts.slice(-4);
      if (!holds) publish();
    },
    hold() {
      holds++;
      return () => { if (!--holds) publish(); };
    },
    consume(ids: string[]) {
      snapshot = { ...snapshot, consumed: new Set([...snapshot.consumed, ...ids]) };
      listeners.forEach(listener => listener());
    },
  };
}
