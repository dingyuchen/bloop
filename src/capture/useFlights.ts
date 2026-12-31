import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import type { Text, View } from 'react-native';
import type { DiveFormHandle } from '../components/DiveForm';
import type { BubbleOverlayHandle, FieldId, Rect } from './contracts';
import { formatField } from './extraction/draft';
import { transcriptDisplay } from './session';
import type { AnimatePatch } from './useCaptureSession';

export const wordStyle = { fontSize: 25, fontWeight: '600', lineHeight: 34, letterSpacing: -0.3 } as const;

function measure(view: ComponentRef<typeof View> | null | undefined): Promise<Rect | null> {
  if (!view) return Promise.resolve(null);
  return new Promise(resolve => view.measureInWindow((x,y,width,height) =>
    resolve(width && height ? { x,y,width,height } : null)));
}

function local(rect: Rect, root: Rect): Rect {
  return { ...rect, x: rect.x - root.x, y: rect.y - root.y };
}

type Pending = { field: FieldId; index?: number; old: string };

export function useFlights() {
  const surface = useRef<number | undefined>(undefined);
  const root = useRef<ComponentRef<typeof View>>(null);
  const form = useRef<DiveFormHandle>(null);
  const overlay = useRef<BubbleOverlayHandle>(null);
  const words = useRef(new Map<string, { node: ComponentRef<typeof Text>; text: string }>());
  const queue = useRef(new Map<number, Pending>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const sequence = useRef(0);
  const next = useRef(0);
  const [pending, setPending] = useState<Pending[]>([]);
  const [display] = useState(transcriptDisplay);
  const viewport = useRef<ComponentRef<typeof View>>(null);
  const reset = useCallback(() => {
    queue.current.clear();
    timers.current.forEach(timer => clearTimeout(timer));
    timers.current.clear();
    overlay.current?.flush();
    setPending([]);
  }, []);
  useEffect(() => reset, [reset]);

  const animate = useCallback<AnimatePatch>((patch, before, after) => {
    const { field, wordIds } = patch;
    const value = after[field];
    const index = Array.isArray(value) ? value.length - 1 : undefined;
    const text = Array.isArray(value) ? value[value.length - 1] : formatField(field, value);
    const active = queue.current;
    const publish = () => setPending([...active.values()]);
    if (index === undefined) {
      for (const [key, entry] of active) if (entry.field === field) active.delete(key);
    }
    if (!wordIds.length || !text) return publish();
    const id = ++sequence.current;
    active.set(id, { field, index, old: index === undefined ? formatField(field, before[field]) : '' });
    publish();
    const land = () => { if (active.delete(id)) publish(); };
    async function launch() {
      const origin = await measure(root.current);
      if (!origin || !form.current || !active.has(id)) return land();
      const ceiling = (surface.current ?? origin.y + origin.height * 0.55) - 16;
      let target = await form.current.measureValue(field, text, index);
      if (target && target.rect.y + target.rect.height > ceiling && active.has(id)) {
        await form.current?.scrollAbove(field, ceiling);
        target = await form.current?.measureValue(field, text, index) ?? null;
      }

      if (!target || !overlay.current || !active.has(id) ||
        target.rect.y < origin.y || target.rect.y + target.rect.height > ceiling + 2) return land();
      async function locate() {
        const release = display.hold();
        let expired = false;
        const timeout = setTimeout(() => { expired = true; release(); }, 350);
        const sourceWords = wordIds.map(key => words.current.get(key));
        const [clip, bounds] = await Promise.all([
          measure(viewport.current), Promise.all(sourceWords.map(word => measure(word?.node))),
        ]);
        clearTimeout(timeout);
        return { clip, bounds, sourceWords, expired, release };
      }
      let position = await locate();
      // The transcript could have moved while the native callback was queued.
      while (position.expired && active.has(id)) {
        const recent = display.read().recent;
        position = await locate();
        if (position.expired && recent === display.read().recent) break;
      }
      const { clip, bounds, sourceWords, expired, release } = position;
      if (!clip) {
        if (!expired) release();
        return land();
      }
      const startIndex = bounds.findIndex(r => r && r.y + r.height > clip.y && r.y < clip.y + clip.height);
      if (startIndex < 0 || !overlay.current || !active.has(id)) {
        if (!expired) release();
        return land();
      }
      if (!expired) setTimeout(release, 330);
      const first = bounds[startIndex]!;
      let count = startIndex + 1;
      while (count < bounds.length && Math.abs((bounds[count]?.y ?? 0) - first.y) < 2) count++;
      const last = bounds[count - 1]!;
      const rect = local({ ...first, width: last.x + last.width - first.x }, origin);
      const label = sourceWords.slice(startIndex, count).map(word => word?.text).join(' ');
      display.consume(wordIds);
      overlay.current.launch({
        id: String(id), source: { ...wordStyle, color: 'white', text: label, rect },
        target: { ...target, text, rect: local(target.rect, origin) },
        onArrive() {
          const entry = active.get(id);
          if (entry?.old) { entry.old = ''; publish(); }
        },
        onLand: land,
      });
    }
    const now = Date.now();
    const start = Math.max(now + 24, next.current);
    next.current = start + 65;
    function later(callback: () => void, delay: number) {
      const timer = setTimeout(() => { timers.current.delete(timer); callback(); }, delay);
      timers.current.add(timer);
    }
    later(() => { if (active.has(id)) void launch().catch(land); }, start - now);
    // Native measurement callbacks can disappear when a row unmounts.
    later(land, start - now + 3500);
  }, [display]);
  const hiddenItems: Partial<Record<FieldId, Set<number>>> = {};
  const hiddenFields = new Set<FieldId>();
  const displayOverrides: Partial<Record<FieldId, string>> = {};
  for (const entry of pending) {
    if (entry.index !== undefined) (hiddenItems[entry.field] ??= new Set()).add(entry.index);
    else if (entry.old) displayOverrides[entry.field] = entry.old;
    else hiddenFields.add(entry.field);
  }
  function setSurface(y:number) { surface.current=y; }
  return { setSurface, root, form, overlay, words, animate, reset, hiddenFields, displayOverrides, hiddenItems, display, viewport };
}
