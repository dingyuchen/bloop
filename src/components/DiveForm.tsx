import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import type { Dive, DiveDraft, FieldId, FlightText } from '../capture/contracts';
import { formatField } from '../capture/extraction/draft';
import { colors, spacing, type as sizes } from '../theme';
import type { Suggestions } from '../sites/mention';
import { SiteRows } from './SiteRows';
import { Editor } from './Editor';
import { labels, lists, visibleCount } from './fields';

type Target = Omit<FlightText, 'text'>;
export type DiveFormHandle = {
  hold(field: FieldId, measured: (bottom: number) => number): () => void;
  measureValue(field: FieldId, displayText: string, itemIndex?: number): Promise<Target | null>;
  scrollAbove(field: FieldId, windowY: number): Promise<void>;
};
export type DiveFormProps = {
  profile?: React.ReactNode;
  dives?: Dive[];
  speaking?: boolean;
  onPull?(): void;
  voice?(field: FieldId, keyboard: () => void, handsFree: boolean): void;
  release?(): void;
  draft: DiveDraft;
  entry?: DiveDraft;
  editable: boolean;
  suggestions?: Suggestions;
  onChange(field: FieldId, value: DiveDraft[FieldId], location?: string): void;
  onBeginEdit?(field: FieldId): void;
  hiddenItems?: Partial<Record<FieldId, ReadonlySet<number>>>;
  hiddenFields?: ReadonlySet<FieldId>;
  displayOverrides?: Partial<Record<FieldId, string>>;
  ref?: Ref<DiveFormHandle>;
};
type Probe = {
  id: number;
  field: FieldId;
  text: string;
  index: number;
  finish(target: Target | null): void;
};
const metrics: FieldId[] = [
  'maxDepth',
  'durationMinutes',
  'oxygenPercent',
  'waterTemperature',
  'visibility',
  'averageDepth',
  'startPressure',
  'endPressure',
  'weight',
];
const meta: FieldId[] = ['date', 'startTime', 'location'];

export function DiveForm({
  profile, dives, draft, entry=draft, suggestions, onPull, voice, release, speaking,
  editable,
  onChange,
  onBeginEdit,
  hiddenItems,
  hiddenFields,
  displayOverrides,
  ref,
}: DiveFormProps) {
  const { fontScale, height } = useWindowDimensions();
  const scale = voice ? fontScale : Math.min(fontScale, 1.25);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const anchors = useRef<Partial<Record<FieldId, ComponentRef<typeof View> | null>>>({});
  const next = useRef(0);
  const [probes, setProbes] = useState<Probe[]>([]);
  const [editing, setEditing] = useState<FieldId>();
  useImperativeHandle(
    ref,
    () => ({
      hold(field, measured) {
        const y = offset.current;
        anchors.current[field]?.measureInWindow((_, top, width, height) => {
          if (!width || !height) return;
          const delta = measured(top + height);
          if (delta > 0) scroll.current?.scrollTo({ y: y + delta, animated: false });
        });
        return () => scroll.current?.scrollTo({ y, animated: false });
      },
      measureValue(field, text, index = 0) {
        if (!anchors.current[field] || !text) return Promise.resolve(null);
        return new Promise((resolve) => {
          const id = ++next.current;
          const timeout = setTimeout(() => finish(null), 800);
          function finish(target: Target | null) {
            clearTimeout(timeout);
            setProbes((old) => old.filter((p) => p.id !== id));
            resolve(target);
          }
          setProbes((old) => [...old, { id, field, text, index, finish }]);
        });
      },
      scrollAbove(field, windowY) {
        return new Promise((resolve) => {
          const anchor = anchors.current[field];
          if (!anchor) return resolve();
          const initial = offset.current;
          anchor.measureInWindow((x, y, w, h) => {
            const delta = y + h + 8 - windowY;
            if (delta <= 0) return resolve();
            offset.current = Math.max(offset.current, initial + delta);
            scroll.current?.scrollTo({ y: offset.current, animated: false });
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          });
        });
      },
    }),
    [],
  );

  function slot(field: FieldId) {
    const site = field === 'siteName',
      small = meta.includes(field),
      metric = metrics.includes(field) || field === 'exposureSuit',
      notes = field === 'notes';
    const fontSize =
      scale * (site ? sizes.site : metric ? sizes.metric : small || notes ? sizes.meta : sizes.item);
    const lineHeight = Math.ceil(scale * (site ? 40 : metric ? 29 : small ? 24 : notes ? 22 : 25));
    const fontWeight: Target['fontWeight'] = small ? '500' : notes ? '400' : site ? '700' : '600';
    const typography = {
      fontSize,
      lineHeight,
      fontWeight,
      letterSpacing: site ? -0.6 : metric ? -0.3 : 0,
    };
    const style = { ...typography, color: small ? colors.meta : colors.ink };
    const value = draft[field];
    const display = displayOverrides?.[field] ?? (voice && site && !value ? 'Unnamed dive' : formatField(field, value));
    const list = lists.includes(field);
    const items = Array.isArray(value) ? value : [display];
    const grow = editable && (!!voice || list || notes);
    const edit = () => { if(speaking) return; onBeginEdit?.(field); setEditing(field); };
    const width = voice && small ? undefined : voice && metric ? (scale > 1.6 ? '100%' : scale > 1.1 ? '50%' : '33.333%') : metric
      ? '33.333%'
      : field === 'date'
        ? 70 * scale
        : field === 'startTime'
          ? 58 * scale
          : undefined;
    const lines = notes ? 2 : 1;
    return (
      <Pressable
        key={field}
        disabled={!editable}
        accessible
        accessibilityRole={editable ? 'button' : 'text'}
        accessibilityLabel={labels[field] + ', ' + (display || 'Empty')}
        onPress={edit}
        onLongPress={voice && (() => voice(field, edit, false))}
        onPressOut={release}
        accessibilityActions={voice && [{name:'activate',label:'Edit'}, {name:'voice',label:'Change by voice'}]}
        onAccessibilityAction={voice && (e => {
          if (speaking) return;
          if (e.nativeEvent.actionName === 'voice') voice(field,edit,true);
          else edit();
        })}
        style={{
          width,
          minWidth: voice ? 44 : undefined,
          marginRight: voice && small ? 12 : 0,
          flex: voice && scale > 1.1 ? undefined : field === 'location' || field === 'buddies' ? 1 : undefined,
          minHeight: editable ? 44 : undefined,
          marginTop: site || small ? 0 : editable ? spacing.gap : scale > 1.15 ? 3 : 7,
        }}
      >
        {!site && !small && (
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{ height: 16 * scale, fontSize: sizes.label * scale, color: colors.muted }}
          >
            {labels[field]}
          </Text>
        )}
        <View
          ref={(node) => {
            anchors.current[field] = node;
          }}
          collapsable={false}
          style={{
            minHeight: lineHeight * lines,
            height: grow ? undefined : lineHeight * lines,
            overflow: 'hidden',
            opacity: (!editable || voice) && !list && hiddenFields?.has(field) ? 0 : 1,
          }}
        >
          {display && list && !editable ? (
            <CaptureList items={items} hidden={hiddenItems?.[field]} style={style}
              probes={probes.filter((p) => p.field === field)} />
          ) : display ? (
            <View style={{ flexDirection: 'row', flexWrap: grow ? 'wrap' : 'nowrap', gap: spacing.item }}>
              {items.map((item, i) => (
                <Text key={i} allowFontScaling={false} numberOfLines={grow ? undefined : lines} style={[style, { maxWidth: '100%', opacity: hiddenItems?.[field]?.has(i) ? 0 : 1 }]}>
                  {item}
                </Text>
              ))}
            </View>
          ) : (
            <View
              style={{
                position: 'absolute',
                top: lineHeight - 9,
                width: site ? 190 : 44,
                height: 2,
                backgroundColor: colors.line,
              }}
            />
          )}
          {/* A native copy uses the same line layout even before a value lands. */}
          {(!list || editable) && probes
            .filter((p) => p.field === field)
            .map((p) => (
              <View
                key={p.id}
                accessibilityElementsHidden
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  opacity: 0,
                  flexDirection: 'row',
                  gap: spacing.item,
                }}
              >
                {items
                  .slice(0, p.index)
                  .filter(Boolean)
                  .map((item, i) => (
                    <Text key={i} allowFontScaling={false} numberOfLines={1} style={style}>
                      {item}
                    </Text>
                  ))}
                <Text
                  allowFontScaling={false}
                  numberOfLines={lines}
                  style={style}
                  onLayout={(event) => {
                    const { x, y, width, height } = event.nativeEvent.layout;
                    anchors.current[field]?.measureInWindow((left, top) =>
                      p.finish({ ...style, rect: { x: left + x, y: top + y, width, height } }),
                    );
                  }}
                >
                  {p.text}
                </Text>
              </View>
            ))}
        </View>
      </Pressable>
    );
  }

  return (
    <>
      <ScrollView
        ref={scroll}
        scrollEnabled={editable && !speaking}
        onScrollEndDrag={onPull && (e => { if (e.nativeEvent.contentOffset.y < -55) onPull(); })}
        alwaysBounceVertical={onPull ? true : undefined}
        scrollEventThrottle={16}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
        contentContainerStyle={{
          paddingHorizontal: spacing.gutter,
          paddingBottom: speaking ? 110 : editable ? 32 : height,
        }}
      >
        {slot('siteName')}
        {editable && suggestions && <>
          <Text style={{color:colors.meta}}>Did you mean</Text>
          <SiteRows items={suggestions.candidates} choose={item => {
            const uncertain=!!draft.location && draft.location===suggestions.location;
            const place=!draft.location || uncertain ? item.location ?? undefined : undefined;
            if(uncertain && !place && !voice) onChange('location',undefined);
            onChange('siteName',item.siteName,place ?? (uncertain ? '' : undefined));
          }} />
        </>}
        <View style={{ flexDirection: voice && scale > 1.1 ? 'column' : 'row', marginTop: 2 }}>{meta.map(slot)}</View>
        {profile}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>{metrics.map(slot)}</View>
        <View style={{ flexDirection: voice && scale > 1.1 ? 'column' : 'row' }}>
          {slot('exposureSuit')}
          {slot('buddies')}
        </View>
        {slot('marineLife')}
        {slot('notes')}
        {slot('diveTypes')}
      </ScrollView>
      {!speaking && editing && (
        <Editor
          dives={dives} field={editing} location={draft.location}
          value={draft[editing]}
          close={() => setEditing(undefined)}
          apply={(value, location) => {
            // Leaving the computer's value as it was does not make it the diver's own.
            if (entry[editing]!=null || (value!=null && JSON.stringify(value)!==JSON.stringify(draft[editing])))
              onChange(editing, value, location);
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}

function CaptureList({ items, hidden, style, probes }: {
  items: string[];
  hidden?: ReadonlySet<number>;
  style: Omit<Target, 'rect'>;
  probes: Probe[];
}) {
  const [width, setWidth] = useState(0);
  const [sizes, setSizes] = useState(new Map<string, number>());
  const nodes = useRef<(ComponentRef<typeof Text> | null)[]>([]);
  const badges = items.map((_, i) => '+' + (i + 1));
  const key = (text: string) => style.fontSize + ':' + text;
  const size = (text: string) => sizes.get(key(text)) ?? Infinity;
  const labels = [...new Set([...items, ...badges])];
  const ready = width > 0 && labels.every((text) => sizes.has(key(text)));
  const count = visibleCount(width, items.map(size), badges.map(size), spacing.item);

  useLayoutEffect(() => {
    if (!ready) return;
    for (const probe of probes) {
      const node = nodes.current[probe.index];
      if (!node || probe.index >= count || items[probe.index] !== probe.text) {
        probe.finish(null);
      } else {
        node.measureInWindow((x, y, width, height) =>
          probe.finish({ ...style, rect: { x, y, width, height } }),
        );
      }
    }
  }, [count, items, probes, ready, style]);

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', gap: spacing.item }}>
      <View pointerEvents="none" accessibilityElementsHidden
        style={{ position: 'absolute', opacity: 0, flexDirection: 'row' }}>
        {labels.map((text) => (
          <Text key={key(text)} allowFontScaling={false} numberOfLines={1} style={style}
            onLayout={(event) => {
              const measured = event.nativeEvent.layout.width;
              setSizes((old) => new Map(old).set(key(text), measured));
            }}>
            {text}
          </Text>
        ))}
      </View>
      {items.slice(0, count).map((text, i) => (
        <Text key={i} ref={(node) => { nodes.current[i] = node; }}
          allowFontScaling={false} numberOfLines={1}
          style={[style, { opacity: hidden?.has(i) ? 0 : 1 }]}>
          {text}
        </Text>
      ))}
      {ready && count < items.length && (
        <Text allowFontScaling={false} style={style}>+{items.length - count}</Text>
      )}
    </View>
  );
}
