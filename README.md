# bloop

An iOS dive log built with Expo SDK 58 (58.1.5), React Native 0.88.2 and React 19.3.0.

## Run locally

Use macOS, Xcode with the iOS 26 SDK or newer, CocoaPods, Node.js and npm. The checks here used Xcode 27 and Node 26.15.0. The three local Swift modules require a native build. Expo Go lacks them.

```sh
npm ci
npx expo run:ios
```

If `ios/` already exists when you reinstall packages, run `pod install` in `ios/` before building. Skia's native libraries are put in place by that step.

The generated app targets iOS 16.4. Voice transcription requires iOS 26, microphone permission and a supported transcription locale. Structured extraction requires iOS 26 and an available Apple Foundation Models language model on Apple Intelligence–capable hardware. The Swift modules check availability at runtime.

## Offline and private

Everything runs on the phone. The app makes no network requests of its own: speech recognition, extraction, the dive site list and the logbook are all local. Links on the credits screen open Safari.

iOS itself may need to download Apple's speech files for your language once, and the Apple Intelligence model once. Until the speech files are there, type instead of speaking. Without Apple Intelligence, built-in rules still fill in the form and the app shows "Using basic recognition".

In a development build, `bloop://capture?demo=1` plays a scripted dive without a microphone.

## Import from a dive computer

Choose Import from dive computer in All dives. Downloads work offline with supported Bluetooth LE computers only. Use a real iPhone because the simulator has no Bluetooth. In development, `bloop://import?demo=1` offers a scripted computer and saves its dives to the logbook.

Each download saves the original bytes and their source in bloop.db, even for dives this version cannot read. A later version can read them again. SQLite keeps DiveJSON 1.0 summaries separate from the full sample profiles so opening the logbook only reads summaries. Your typed and spoken entries stay separate from both. Your edits take precedence and clearing a field reveals the computer reading again. Deleting a dive clears its recordings but retains their keys to prevent another import.

Choose Export logbook in All dives or Export dive in a dive’s ••• menu. DiveJSON keeps the full recorded data. UDDF shares compatible fields with Subsurface, MacDive and other logbooks.

Before publishing, meet the LGPL 2.1 terms for libdivecomputer and libdc-swift. The library is statically linked, so users must be able to relink the app with a modified library.

## Dive sites

`src/sites/sites.json` holds about 4,200 named dive sites. There is no complete list of the world's dive sites, so any other name can be logged too. `src/sites/match.ts` compares names by sound, because the recogniser often mishears them ("a melfer out" for Um El Faroud). It writes a name only when it is sure. Otherwise it keeps what was said and suggests matches.

The list combines OpenStreetMap, Diver Earth, OpenDiving Commons, Thermocline, Wikidata, NOAA, Natural Earth and GeoNames data. It is under the Open Database License, so a published app must show the credit (All dives, About and credits) and offer the list as a free download. See `src/sites/SOURCES.md`. To rebuild it, run `sh scripts/sites/get.sh`, which needs a network connection.

## Code map

- Expo Router starts at expo-router/entry. The stack in src/app/_layout.tsx connects the logbook and the capture screen. /dive/[id] opens the logbook on that dive.
- src/capture manages capture sessions and extraction. `extraction/quantities.ts` reads measurements from ordinary speech without a language model and skips ones that are not about this dive. `node scripts/speech/score.mjs` scores the rules on sample sentences. modules/dive-speech handles speech input and modules/dive-log-extractor uses Foundation Models with a Swift schema.
- src/logbook has the dive pages' trip list, voice edits and undo. src/sites has the dive site list and matcher.
- modules/dive-computer handles Bluetooth and profile downloads. src/computer matches dives and drives the import screen.
- src/storage opens bloop.db with expo-sqlite and stores dive records. src/effects uses Skia for drawing.

Run `npm test` for Node tests, `npm run typecheck` for TypeScript and `npm run lint` for ESLint. These checks do not exercise device speech or model availability.

### Offline trip maps

Tap a trip heading in All dives to see the dives by day. Tap a map dot to
highlight that site's dives. Maps use dive computer positions and unambiguous
catalogue matches. Bundled coastlines total 4,221,591 bytes (2,669,242 gzipped).

To rebuild the bundled [coastlines](src/sites/SOURCES.md#offline-coastlines),
unzip GSHHG 2.3.7 binary data and run
`node scripts/build-coast.mjs /path/to/directory-containing-gshhs_f.b`
from the project root after rebuilding the site catalogue.
