import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { prepareSpeech } from '../../modules/dive-speech';
import { colors } from '../theme';

// Dive boats have no signal, so fetch the speech files before they are needed.
// Offline this fails quietly and is tried again when the app is next opened.
function prepare() {
  void prepareSpeech().catch(() => {});
}

export default function Layout() {
  useEffect(() => {
    prepare();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') prepare(); });
    return () => sub.remove();
  }, []);
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.paper },
          headerStyle: { backgroundColor: colors.paper },
          headerShadowVisible: false,
          headerTintColor: colors.ink,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: 'Logbook' }} />
        {/* Swiping back from anywhere would close the profile while scrubbing. The edge still works. */}
        <Stack.Screen name="profile/[id]" options={{ headerShown: false, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="stats" options={{ headerShown: false }} />
        <Stack.Screen name="trip/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="import" options={{ title: "Dive computer" }} />
        <Stack.Screen name="capture" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="dive/[id]" options={{ title: 'Dive' }} />
      </Stack>
    </>
  );
}
