import { useLocalSearchParams } from 'expo-router';
import { memo, useSyncExternalStore, useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Keyboard, Linking, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { type FrameInfo, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '../capture/useCaptureSession';
import { useFlights, wordStyle } from '../capture/useFlights';
import { DiveForm } from '../components/DiveForm';
import { BubbleOverlay, WaterSurface } from '../effects';
import { colors } from '../theme';

function Button({ label, action, primary = false }: {
  label: string; action?: () => void; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!action}
    onPress={action} style={({ pressed }) => [styles.button, primary && styles.primary,
      { opacity: pressed || !action ? 0.55 : 1 }]}>
    <Text maxFontSizeMultiplier={1.2} style={[styles.label, primary && { color: colors.ink }]}>{label}</Text>
  </Pressable>;
}

const Transcript = memo(function Transcript({ words, display, height }:
  Pick<ReturnType<typeof useFlights>, 'words' | 'display'> & { height: number }) {
  const { recent, consumed } = useSyncExternalStore(display.subscribe, display.read);
  const [contentHeight, setContentHeight] = useState(0);
  return <>
    <View accessible accessibilityLabel={recent.map(part => part.text).join(' ')}
      onLayout={event => setContentHeight(event.nativeEvent.layout.height)} style={styles.words}>
      {recent.map((part, i) => part.words.map(({ id, text }) => {
        const opacity = consumed.has(id) ? 0.3 : !part.isFinal ? 0.6 : i < recent.length - 1 ? 0.62 : 1;
        return <Text key={id} allowFontScaling={false} ref={node => {
          if (node) words.current.set(id, { node, text });
          else words.current.delete(id);
        }} style={[wordStyle, { color: 'white', opacity }]}>{text}</Text>;
      }))}
    </View>
    {contentHeight > height && <View style={styles.fade} />}
  </>;
});

export default function Capture() {
  const { root, overlay, ...flights } = useFlights();
  const { height } = useWindowDimensions();
  const [ready, setReady] = useState(false);
  const onWarm = useCallback(() => setReady(true), []);
  const initial = useSharedValue(0.5);
  const [amplitude, setAmplitude] = useState(initial);
  const waterLevel = useSharedValue(height * 0.55);
  const time = useSharedValue(0);
  const still = useReducedMotion();
  useFrameCallback(useCallback((frame: FrameInfo) => {
    'worklet';
    time.set(frame.timeSinceFirstFrame / 1000);
  }, [time]), !still);
  return <View ref={root} collapsable={false} style={styles.root}>
    {ready && <Session flights={flights} waterLevel={waterLevel} time={time} onAmplitude={setAmplitude} />}
    <BubbleOverlay ref={overlay} amplitude={amplitude} time={time} waterLevel={waterLevel}
      onWarm={ready ? undefined : onWarm} />
  </View>;
}

type Scalar = ReturnType<typeof useSharedValue<number>>;

function Session({ flights, waterLevel, time, onAmplitude }: {
  flights: Omit<ReturnType<typeof useFlights>, "root" | "overlay">; waterLevel: Scalar; time: Scalar; onAmplitude: (value: Scalar) => void;
}) {
  const { demo } = useLocalSearchParams<{ demo?: string }>();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { form, words, animate, reset, hiddenFields, displayOverrides, hiddenItems, display, viewport } = flights;
  const session = useCaptureSession(__DEV__ && demo === '1', animate, display);
  const { phase, draft, hasTranscript, typing, amplitude, commands } = session;
  const review = phase === 'reviewing' || phase === 'saving';
  const busy = phase === 'finishing' || phase === 'saving';
  const [input, setInput] = useState('');
  const [keyboard, setKeyboard] = useState(0);
  const [noticeHeight, setNoticeHeight] = useState(40);
  useEffect(() => {
    if (session.notice) AccessibilityInfo.announceForAccessibility(session.notice);
  }, [session.notice]);
  useEffect(() => onAmplitude(amplitude), [amplitude, onAmplitude]);
  const water = { amplitude, time, waterLevel };
  const bottom = Math.max(insets.bottom + 4, 24);
  const pool = bottom + 94 + (session.notice ? noticeHeight : 0);
  useEffect(() => {
    waterLevel.set(withTiming(review ? height - pool : height * 0.55, { duration: 850 }));
    if (review) reset();
  }, [height, pool, reset, review, waterLevel]);
  useEffect(() => {
    if (review) return;
    const show = Keyboard.addListener('keyboardWillShow', e => setKeyboard(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(0));
    return () => { show.remove(); hide.remove(); setKeyboard(0); };
  }, [review]);

  // A recognition warning can appear during takeoff. Keep the words anchored.
  const transcriptBottom = bottom + 90 + (typing ? 64 : phase === 'error' ? 48 : 0) + (session.notice ? Math.max(40, noticeHeight) : 40);
  const visibleHeight = Math.max(0, Math.min(200, height * 0.45 - transcriptBottom - 22));
  const count = Object.keys(draft).length;
  const action = review ? session.save : () => commands.current?.finish(input);
  const title = review ? (busy ? 'Saving…' : 'Save dive') : (busy ? 'Finishing…' : 'Done');
  const canSave = count > 0 || hasTranscript;
  const showStatus = !typing && (!hasTranscript || phase !== 'listening');
  return <>
    <View style={{ flex: 1, paddingTop: insets.top + 6, marginBottom: review ? pool + 12 : 0 }}>
      <DiveForm suggestions={session.suggestions} ref={form} draft={draft} editable={phase === 'reviewing'}
        onChange={session.change} onBeginEdit={session.beginEdit}
        hiddenItems={hiddenItems} hiddenFields={hiddenFields} displayOverrides={displayOverrides} />
    </View>
    <WaterSurface {...water} />
    {!review && !keyboard && <View ref={viewport} collapsable={false} pointerEvents="none" style={[styles.transcript,
      { bottom: transcriptBottom, height: visibleHeight }]}>
      {showStatus ? <View accessible accessibilityLiveRegion="polite">
        <Text maxFontSizeMultiplier={1.3} style={styles.status}>{busy ? 'Finishing…' : session.status}</Text>
      </View> : <Transcript words={words} display={display} height={visibleHeight} />}

    </View>}
    <View style={[styles.controls, { bottom: review || !keyboard ? bottom : keyboard + 8 },
      !review && !!keyboard && styles.keyboard]}>
      {!!session.notice && (review || !keyboard) && <Text maxFontSizeMultiplier={1.5} onLayout={e => setNoticeHeight(e.nativeEvent.layout.height)}
        style={[styles.notice, { paddingBottom: 12 }]}>{session.notice}</Text>}
      {phase === 'error' && <View style={styles.bar}>
        {session.denied && <Button label="Open Settings" action={() => Linking.openSettings()} />}
        <Button label="Try again" action={() => commands.current?.retry()} />
      </View>}
      {!review && typing && <TextInput autoFocus maxFontSizeMultiplier={1.4} value={input} onChangeText={setInput}
        placeholder="Describe your dive…" accessibilityLabel="Dive description" style={styles.input}
        editable={!busy} returnKeyType="send" onSubmitEditing={() => {
          commands.current?.submit(input);
          setInput('');
        }} />}
      <View style={styles.bar}>
        <Button label="Close" action={busy ? undefined : () => session.close(input)} />
        {review ? <Text maxFontSizeMultiplier={1.4} style={[styles.notice, { flexShrink: 1, marginHorizontal: 8 }]}>{count} {count === 1 ? 'field' : 'fields'} filled</Text>
          : !typing && !busy && <Button label="Type instead" action={() => commands.current?.type()} />}
        <Button label={title} primary action={busy || (review && !canSave) ? undefined : action} />
      </View>
    </View>
  </>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  transcript: { position: 'absolute', left: 24, right: 24, overflow: 'hidden', justifyContent: 'flex-end' },
  fade: { position: 'absolute', top: 0, left: 0, right: 0, height: 52,
    experimental_backgroundImage: 'linear-gradient(to bottom, rgba(12, 111, 146, 0.92), rgba(12, 111, 146, 0))' },
  words: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, flexShrink: 0 },
  status: { ...wordStyle, color: 'white' },
  controls: { position: 'absolute', left: 24, right: 24 },
  keyboard: { backgroundColor: colors.ink, padding: 10, borderRadius: 24 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { backgroundColor: 'white', paddingHorizontal: 16, height: 48, borderRadius: 18,
    marginBottom: 10, fontSize: 18, color: colors.ink },
  notice: { fontSize: 13, color: 'white', textAlign: 'center' },
  label: { fontWeight: '600', color: 'white', fontSize: 16 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: 'white', height: 56, borderRadius: 28, paddingHorizontal: 22 },
});
