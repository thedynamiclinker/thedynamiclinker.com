# Tabulate

A phone-sized score editor for melodies, guitar and percussion.
The browser version is at https://ld0.org/yhwh/ios/tabulate/. The same files
are bundled into Android and iOS. Recording, pitch tracking, basic editing,
two-line estimation, playback and MusicXML export run locally.

## Try it

- **Sheet music** follows one sung, hummed or played line. Use **Guitar tab**
  for picked notes on a standard six-string guitar. The same pitch has several
  possible fingerings. Tap a number to change its string.
- **Percussion** follows attacks on one rhythm line. Select it before recording.
- **Voice + guitar** estimates two lines. Start with a clear high melody over
  picked low notes. Use **Both**, **Voice** or **Guitar** to play or export.
  A separated stereo file helps when the parts cross. Both lines use concert
  pitch. They are synthesized on playback. This does not extract audio stems.
- Select a note, choose **Sing replacement**, choose a count and sing.
  Review the octave and timing. **Apply replacement** changes only that phrase.
  **Fix up** can move pitches to a scale or snap the rhythm to eighths or
  sixteenths. **Restore original** resets the selected part.
- For the original Spark 40, use the phone microphone beside the amp. For a
  direct recording, connect the Spark to a Mac or Windows PC over USB, select
  it as the recording input and open the web app there. Alternatively use
  **Import**. Keep backing tracks and delay off during initial tests.

The score uses 4/4, a sixteenth-note display grid and twelve equal divisions of
the octave. Detected note times are retained separately from notation rounding.
Solo melodies cover C2 through E6. Guitar tab starts at E2. Dense chords,
room reflections, coincident harmonics, distortion and overlapping pitches
can produce missing, extra or swapped notes. The physical strings, tempo and
key are estimates. Percussion does not identify individual kit pieces.

## Storage and optional review

Takes store note events on the device, retaining the 30 most recent. Keep
the app open for recordings up to five minutes. File imports are limited
to 24 MiB. A shared link carries note data in the fragment and can be read by
anyone who gets the link. Export MusicXML for longer takes.

The optional ChatGPT connection uses system browser sign-in on Android and
iOS 15+. The account panel can send one selected part's timing and pitches
for suggestions when requested. It can use plan limits or credits. The web
version and older Apple devices offer a copyable prompt. Audio stays local.

## Build and check

Run these from native/tabulate. The web source lives in one directory in Git.
Copy it into an empty web directory for local checks, as CI does.

```sh
cp -R ../../site/yhwh/ios/tabulate web
node tests/pitch.js
node tests/music.cjs
node tests/score.cjs
node tests/duet.cjs
# With Playwright on the Node path and CHROME_PATH set to a Chromium executable
node tests/browser.cjs
node tests/duet-browser.cjs
# Android SDK platform and build tools 35
bash android/build.sh
# macOS with Xcode
bash ios/build.sh
```

Tabulate CI exercises the Android input on an emulator and feeds synthetic
samples through the iOS bridge on a simulator. Only the master release job
can use the private per-package Android signing record. Bump the version code
on every new release. The Apple device artifact needs personal provisioning.
Use the verified IPA from the same revision on the unlisted iOS page.
Keep developer certificates, device profiles and signed family packages private.
