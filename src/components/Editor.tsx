import { getSiteMatcher, pastSites } from '../sites';
import type { SiteCandidate } from '../sites/contracts';
import { listDives } from '../storage';
import { SiteRows } from './SiteRows';
import { useEffect, useState, useRef } from 'react';
import { Button, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Dive, DiveDraft, FieldId } from '../capture/contracts';
import { colors } from '../theme';
import { labels, lists, parseInput, types, units } from './fields';

type Props = {
  dives?: Dive[];
  field: FieldId;
  value: DiveDraft[FieldId];
  close(): void;
  location?: string;
  apply(value: DiveDraft[FieldId], location?: string): void;
};

export function Editor({ dives, field, location, value, close, apply }: Props) {
  const measurement = value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  const [unit, setUnit] = useState(measurement?.unit ?? units[field]?.[0]);
  const [input, setInput] = useState(
    Array.isArray(value) ? value.join(', ') : String(measurement?.value ?? value ?? ''),
  );
  const [initial]=useState(input);
  const nativeInput=useRef<React.ComponentRef<typeof TextInput>>(null);
  const [error, setError] = useState('');
  const [matches, setMatches] = useState<SiteCandidate[]>([]);
  const [past, setPast] = useState(()=>field==='siteName' && dives ? pastSites([...dives].reverse()) : []);
  // Load the list as the editor opens, so it never holds up typing.
  useEffect(() => { if (field === 'siteName') getSiteMatcher(); }, [field]);
  useEffect(() => {
    if (field !== 'siteName' || dives) return;
    void listDives().then(rows => setPast(pastSites(rows))).catch(() => {});
  }, [field, dives]);
  useEffect(() => {
    if (field !== 'siteName' || !input.trim()) return;
    const timer = setTimeout(() => {
      setMatches(getSiteMatcher()?.search(input, { past, location }, 6) ?? []);
    }, 150);
    return () => clearTimeout(timer);
  }, [field, input, past, location]);
  const numeric = units[field] || field === 'oxygenPercent' || field === 'durationMinutes';
  const hint =
    field === 'date'
      ? 'YYYY-MM-DD'
      : field === 'startTime'
        ? 'HH:mm'
        : field === 'oxygenPercent'
          ? 'Oxygen (%)'
          : field === 'durationMinutes'
            ? 'Minutes'
            : lists.includes(field)
              ? 'Separate items with commas'
              : '';
  const items = input
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  function save() {
    try {
      apply(parseInput(field, input, unit));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the value.');
    }
  }
  return (
    <Modal presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 12 }}>
          <Button title="Cancel" onPress={close} />
          <Button title="Done" onPress={save} />
        </View>
        <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 24, gap: 14 }}
        >
          <Text
            accessibilityRole="header"
            style={{ fontSize: 24, color: colors.ink, fontWeight: '600' }}
          >
            {labels[field]}
          </Text>
          {field !== 'diveTypes' && (
            <>
              {!!hint && <Text style={{ color: colors.meta }}>{hint}</Text>}
              <TextInput
                autoFocus
                accessibilityLabel={labels[field]}
                ref={nativeInput}
                {...(field==='siteName'?{defaultValue:initial}:{value:input})}
                autoCorrect={field==='siteName'?false:undefined}
                onChangeText={text => { setInput(text); setMatches([]); }}
                multiline={field === 'notes' || lists.includes(field)}
                keyboardType={
                  field === 'waterTemperature' || field === 'date' || field === 'startTime'
                    ? 'numbers-and-punctuation'
                    : numeric
                      ? 'decimal-pad'
                      : 'default'
                }
                style={{
                  backgroundColor: 'white',
                  color: colors.ink,
                  fontSize: 20,
                  padding: 14,
                  borderRadius: 12,
                }}
              />
            </>
          )}
          {!!input && !!matches.length && <SiteRows items={matches}
            choose={item => apply(item.siteName, item.location ?? undefined)} />}
          {field === 'siteName' && <Text style={{ color: colors.meta, fontSize: 12 }}>
            Dive sites © OpenStreetMap contributors, Diver Earth, OpenDiving Commons and Thermocline (ODbL 1.0). Towns © GeoNames (CC BY 4.0). Full credits in All dives.
          </Text>}
          {!!error && (
            <Text accessibilityRole="alert" style={{ color: colors.danger }}>
              {error}
            </Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(units[field] ?? (field === 'diveTypes' ? types : lists.includes(field) ? items : [])).map(
              (item, i) => {
                const selected = units[field] ? item === unit : items.includes(item);
                const remove = field !== 'diveTypes' && !units[field];
                return (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={remove ? 'Remove ' + item : item}
                    onPress={() =>
                      units[field]
                        ? setUnit(item)
                        : setInput(
                            (selected ? items.filter((v) => v !== item) : [...items, item]).join(', '),
                          )
                    }
                    style={{
                      padding: 14,
                      borderRadius: 24,
                      backgroundColor: selected ? colors.ink : 'white',
                    }}
                  >
                    <Text style={{ color: selected ? 'white' : colors.ink }}>
                      {item}
                      {remove ? ' ×' : ''}
                    </Text>
                  </Pressable>
                );
              },
            )}
          </View>
          <Button title="Clear field" onPress={() => {nativeInput.current?.clear(); setInput(''); setMatches([]);}} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
