import { Canvas, Fill, ImageShader, Rect, Shader, Skia } from '@shopify/react-native-skia';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  cancelAnimation, Easing, ReduceMotion, useAnimatedReaction, useDerivedValue,
  useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { BubbleOverlayHandle, Flight, WaterlineProps } from '../capture/contracts';
import { colors } from '../theme';
import { callbacks, lifetime } from './lifecycle';
import { dropShader, waterShader } from './shaders';
import { texture } from './texture';

const water = Skia.RuntimeEffect.Make(waterShader)!;
const drop = Skia.RuntimeEffect.Make(dropShader)!;

function afterDraws(done: () => void) {
  scheduleOnUI(() => {
    'worklet';
    requestAnimationFrame(() => requestAnimationFrame(() => scheduleOnRN(done)));
  });
}

function useWater({ waterLevel, time, amplitude }: WaterlineProps, still: boolean) {
  return useDerivedValue(() => ({
    T: still ? 0 : time.value,
    am: still ? 0 : amplitude.value,
    lv: waterLevel.value,
  }));
}

export function WaterSurface(props: WaterlineProps) {
  const uniforms = useWater(props, useReducedMotion());
  return (
    <Canvas colorSpace="srgb" style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      <Fill><Shader source={water} uniforms={uniforms} /></Fill>
    </Canvas>
  );
}

function prepare({ source, target }: Pick<Flight, "source" | "target">, still: boolean) {
  const multiline = target.rect.height > target.lineHeight * 1.5;
  const a = texture(source, still);
  try {
    const b = texture(target, still || multiline);
    const x = Math.min(source.rect.x, target.rect.x) - 60;
    const y = Math.min(source.rect.y, target.rect.y) - 50;
    const center = ({ x, y, width, height }: Flight['source']['rect']) =>
      [x + width / 2, y + height / 2];
    return {
      a, b, still,
      bounds: {
        x, y,
        width: Math.max(source.rect.x + source.rect.width, target.rect.x + target.rect.width) + 60 - x,
        height: Math.max(source.rect.y + source.rect.height, target.rect.y + target.rect.height) + 50 - y,
      },
      params: {
        sourceInk: Array.from(Skia.Color(source.color ?? colors.ink)).slice(0, 3),
        targetInk: Array.from(Skia.Color(target.color ?? colors.ink)).slice(0, 3),
        a0: center(source.rect), b0: center(target.rect),
        sa: [a.width, a.height], sb: [b.width, b.height],
        seed: Math.random(), still: Number(still), multiline: Number(multiline),
      },
    };
  } catch (error) {
    a.image.dispose();
    throw error;
  }
}

type Entry = ReturnType<typeof prepare> & ReturnType<typeof callbacks> & { key: number; resource: ReturnType<typeof lifetime> };

function Drop({ entry, level, warm = false }: { entry: Entry; warm?: boolean; level: ReturnType<typeof useWater> }) {
  const { params, still, arrive, land, bounds, a, b } = entry;
  useEffect(() => entry.resource.mount(), [entry]);
  const progress = useSharedValue(0);
  useAnimatedReaction(() => progress.value >= .7, (ready, previous) => {
    if (ready && !previous) scheduleOnRN(arrive);
  });
  useEffect(() => {
    if (warm) {
      let mounted = true;
      afterDraws(() => { if (mounted) land(); });
      return () => { mounted = false; };
    }
    progress.value = withTiming(1, {
      duration: still ? 200 : 1050,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    }, finished => {
      if (finished) scheduleOnRN(land);
    });
    return () => cancelAnimation(progress);
  }, [progress, still, land, warm]);
  const uniforms = useDerivedValue(() => ({ ...level.value, ...params, t: progress.value }));
  return (
    <Rect {...bounds}>
      <Shader source={drop} uniforms={uniforms}>
        <ImageShader {...a} x={0} y={0} fit="fill" tx="decal" ty="decal" />
        <ImageShader {...b} x={0} y={0} fit="fill" tx="decal" ty="decal" />
      </Shader>
    </Rect>
  );
}

// A blank glyph gives transparent pixels at t=0 without changing the blend
// mode or letting Skia cull the draw. Both branches use the same two images.
function WarmDrop({ level, ready }: { level: ReturnType<typeof useWater>; ready: () => void }) {
  const [entry, setEntry] = useState<Entry>();
  useEffect(() => {
    const label = { text: ' ', rect: { x: 32, y: 32, width: 64, height: 34 },
      fontSize: 25, fontWeight: '600', lineHeight: 34, letterSpacing: -0.3 } as const;
    try {
      const data = prepare({ source: label, target: label }, false);
      const resource = lifetime(afterDraws, () => { data.a.image.dispose(); data.b.image.dispose(); });
      queueMicrotask(() => setEntry({ ...data, key: -1, resource, arrive() {}, land: ready }));
      return () => resource.retire();
    } catch (error) {
      console.warn('Bubble warmup failed', error);
      ready();
    }
  }, [ready]);
  return entry ? <Drop warm entry={entry} level={level} /> : null;
}

export const BubbleOverlay = forwardRef<BubbleOverlayHandle, WaterlineProps & { onWarm?: () => void }>(
  function BubbleOverlay(props, ref) {
    const still = useReducedMotion();
    const level = useWater(props, still);
    const active = useRef(new Map<number, Entry>());
    const next = useRef(0);
    const [entries, setEntries] = useState<Entry[]>([]);
    const flush = useCallback(() => {
      for (const entry of Array.from(active.current.values())) entry.land();
    }, []);
    const retired = useRef(new Set<Entry>());
    useEffect(() => {
      const waiting = retired.current;
      return () => {
        flush();
        for (const entry of waiting) entry.resource.retire();
        waiting.clear();
      };
    }, [flush]);
    useEffect(() => {
      for (const entry of retired.current) {
        if (entries.includes(entry)) continue;
        retired.current.delete(entry);
        entry.resource.retire();
      }
    }, [entries]);
    useImperativeHandle(ref, () => ({
      flush,
      launch(flight) {
        const key = next.current++;
        let data: ReturnType<typeof prepare>;
        try {
          data = prepare(flight, still);
        } catch (error) {
          console.warn('Skipping bubble animation', error);
          callbacks(flight).land();
          return;
        }
        const events = callbacks({
          onArrive: flight.onArrive,
          onLand() {
            retired.current.add(entry);
            active.current.delete(key);
            setEntries(Array.from(active.current.values()));
            flight.onLand();
          },
        });
        const resource = lifetime(
          afterDraws,
          () => { data.a.image.dispose(); data.b.image.dispose(); },
        );
        const entry = { ...data, ...events, key, resource };
        active.current.set(key, entry);
        setEntries(Array.from(active.current.values()));
      },
    }), [flush, still]);
    return (
      <Canvas colorSpace="srgb" style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
        {props.onWarm && <WarmDrop level={level} ready={props.onWarm} />}
        {entries.map(entry => <Drop key={entry.key} entry={entry} level={level} />)}
      </Canvas>
    );
  }
);
