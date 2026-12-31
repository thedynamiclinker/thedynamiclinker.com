# Tabulate

A mobile recording and score editor for melodies, guitar and percussion.
The browser version is at https://ld0.org/yhwh/ios/tabulate/. The same files
are bundled into Android and iOS. Recording, pitch tracking, score editing,
multipart estimation, playback and MusicXML export run locally.

## Try it

[Start the guided Moonlight Sonata demo](https://ld0.org/yhwh/ios/tabulate/#moonlight).
The 40-second piano performance includes voices and room noise. The offline
app loads a metadata-stripped MP3 from demo-audio.js and transcribes it on
the device each time. The guided tour stays on screen while you edit and
play back the score. Its final exercise tries several parts on the same audio.
Use **Settings** for English or bilingual English and Simplified Chinese
terms. Tap an information button for examples. The scale guide plays the
scale in the key you selected.


- **Sheet music** follows a melody or a moving line over held piano bass.
  **Auto** looks for repeated upper attacks independent of the bass. When
  it finds them, the full score pairs treble and bass staves. Select a hand
  to edit or play it alone. A detected octave has two editable pitches.
  Use **Guitar tab**
  for picked notes on a standard six-string guitar. The same pitch has several
  possible fingerings. Tap a number to change its string.
- **Percussion** follows attacks on one rhythm line. Select it before recording.
- In sheet music and percussion, twice the horizontal distance between note
  starts means twice the elapsed time. All parts share the same time scale,
  including across bar lines and on the last line of a score.
- The score hides all rest symbols by default. Gaps and empty bars stay blank.
  Turn on **Settings → Show all rests** to see every pause. The preview and
  score update immediately. The preference stays on this device. Playback
  and MusicXML always include the full timing.
- **Multiple parts** estimates up to four
  pitched lines, even in a mono recording. Leave **Instrument hints** on Auto
  or specify a number of parts and any instruments you recognize. The tracker
  uses pitch range, tone, continuity and stereo position to group notes.
  **Full score** aligns all parts at concert pitch. Choose an individual part to
  listen, correct the notes, change its clef or export just that part.
  **Find parts → Try piano score** reprocesses the original recording on
  this device and keeps both scores in History. Use **Try as a single part**
  if the bass came from overtones of the same instrument.
  Clear, separate melodies work best. The app estimates notes and synthesizes
  playback. It cannot isolate each performer's original audio.
- Drag across notes or frets to select a phrase. You can also select a
  single note and choose **Sing replacement**. Sing one note at a time.
  Review the octave and timing. **Apply replacement** changes only that phrase.
  **Fix up** can change the printed key signature without changing pitches.
  Adjust the tempo (24–220 BPM) or snap to eighths, eighth-note triplets or
  sixteenths. The two hands share a grid. Pitch correction is optional.
  **Restore original** returns to the first transcription.
- For the original Spark 40, use the phone microphone beside the amp. For a
  direct recording, connect the Spark to a Mac or Windows PC over USB, select
  it as the recording input and open the web app there. Alternatively use
  **Import**. Keep backing tracks and delay off during initial tests.

The score uses 4/4 and twelve equal divisions of the octave. The estimator
compares repeating intervals, contours and bass changes across two, three
and four attacks. A clear pulse can regularize a repeated figure. Ambiguous
passages keep their detected starts. The score and MusicXML use one rhythmic
grid per take, either straight or triplet. Triplet eighths are beamed by beat
and exported as 3 in the time of 2. **Original** follows recorded onset times
even where the written notes have moved. Strong overtones can resemble
octaves. A second moving melody, changes of meter or a mix of straight and
triplet rhythms can require manual correction.
Solo melodies cover C2 through E6. Guitar tab starts at E2. Dense chords,
room reflections, coincident harmonics, distortion and overlapping pitches
can produce missing, extra or swapped notes. The physical strings, tempo and
key are estimates. Percussion does not identify individual kit pieces.

## Find a take and build an arrangement

Tap **History** beside **Studio** to see your recordings and scores.
Your search, filter and position stay in place when you switch back
from the score. In Studio, **All takes** opens the unfiltered list.
Each row shows a timestamp, estimated key, and the first five notes. Star favorites, rename them or search by the opening pitches, such
as CDEFG. **Original** plays the recording and **Play score** plays the
written notes. Use **Make project** to keep earlier versions as you edit.
Restoring an older version also keeps the current version.

Use **Play score** to check the written pitches and timing with a neutral
reference tone. **Original** always plays the saved recording. To change
how a recording sounds, use **Smart fix**.

## Edit a performance

Open **Tutorials** for ten guided lessons. Each walks through the actual
controls and stays visible while you try them. Try a splice on the Moonlight
demo to replace the speech from 21 to 27 seconds with a clean phrase.

In **Project tracks**, drag across the waveform or notes. Select **Replace
passage** and record, import or choose a saved clip. Trim the donor, then
listen to the transition before applying. Fit keeps the old duration.
**Use new length** moves later material on that track. You can also use
a sung guide for the written score. Sources stay available after a splice.

In History, drag a recording by its handle onto another take to layer them.
Tap the handle to choose a destination without dragging. In **Project tracks**,
drag a saved take onto **+ Add a track** or drop it on a waveform to preview
a splice. Select the replacement range first to target a specific passage.
Use Undo to reverse a change.

Layer recordings with **Add track**. Set the start of a track, pan and volume. Solo or mute parts and export the mix to stereo WAV. The project
score aligns parts for MusicXML. Undo and saved versions
preserve earlier choices. Export important mixes and keep source backups.

## Follow the notes

During **Original**, a soft highlight follows the detected notes at the time they
were recorded. During **Play score** it follows the arranged timing and
playback speed. Seek in the recording or follow both lines of a duet.
The highlight clears during rests or when playback stops. **Follow** moves just the score. Scroll the
score yourself to pause and tap **Resume** to jump back. Toggle Follow in
the player or Settings. The app remembers your preference.

Tap the clef on the left of a staff or use **Clef** above it. **Auto**
weighs how long notes would need extra lines above or below each staff
and avoids frequent switches. **Treble clef** and **Bass clef** override
that choice for a part. They move the printed notes without changing the
pitches, fret numbers or sound. Each take and project version retains
its clef choices. MusicXML includes the chosen clefs. A shared note link
uses automatic layout.

## Storage

Takes keep note events in local storage and audio in IndexedDB. The
microphone saves a mono 16-bit WAV at the input rate. Imports retain their
original bytes and channels. A recording without clear notes can still be
cleaned and exported. Deleting a take keeps recordings referenced by other takes
or project versions. Older scores
and shared links have no recording. Export important work before clearing
app or browser storage. An unavailable audio store triggers an on-screen
warning with an option to retry. Keep the app open for recordings up to
five minutes. File imports are limited to 24 MiB. A shared link carries
note data in its URL fragment and can be opened by anyone who gets it.

## Smart fix

Open a recording in Studio or select a source in Project files. Tap
**Smart fix**, type the request, then **Submit**. Listen to the returned
WAV, compare the original, or use **Edit this version** to send the result
as the next input. Each successful edit saves a separate take in History.
If storage is full, export the result before closing.

Every submission uses the OpenAI API key. The ChatGPT session is separate
and optional. The gear controls reasoning effort (Max by default) and the key.
Mobile builds reuse secure storage. The HTTPS web app keeps the key in memory
for the current tab only. API and Code Interpreter charges apply.

1. Read the selected recording from the audio store. Never infer the requested
   edit from the text or from the detected notes.
2. Place the file bytes as base64 in recording.txt in a fresh temporary
   OpenAI container. The [Responses request](https://developers.openai.com/api/docs/guides/audio-understanding)
   includes the same clip as input_audio and the exact prompt as input_text.
   GPT-6.3 Astra listens to the input and uses [Code Interpreter](https://developers.openai.com/api/docs/guides/tools-code-interpreter)
   to create the finished audio in the container.
3. Download the assistant-created WAV from that workspace. Request container
   deletion on completion or failure. Inactive containers expire after 20 minutes.
   Closing Smart fix cancels the local wait. Remote processing may still incur
   charges. Activity shows upload confirmation and progress.
4. Keep the returned bytes intact for storage and export. Playback and
   transcription use a decoded copy. Failed requests, text replies and
   invalid audio never trigger a local render or a replacement take.

Supported WAV, MP3, M4A/MP4, WebM and Ogg inputs use their original bytes
within the 40 MiB data URL limit. Other decodable inputs use a full-length
WAV for transmission. The mobile transfer limit for a returned WAV is 24 MiB.
If the returned samples are identical, the app flags this and offers a download
without adding a duplicate take.

## Build and check

Run these from native/tabulate. The web source lives in one directory in Git.
Copy it into an empty web directory for local checks, as CI does.

```sh
cp -R ../../site/yhwh/ios/tabulate web
node tests/pitch.js
node tests/music.cjs
node tests/score.cjs
node tests/duet.cjs
node tests/keyboard.cjs
node tests/rhythm.cjs
node tests/engrave.cjs

# With Playwright on the Node path and CHROME_PATH set to a Chromium executable
node tests/browser.cjs
node tests/piano.cjs
node tests/duet-browser.cjs
node tests/selection.cjs
node tests/guide.cjs
node tests/original.cjs
node tests/studio.cjs
node tests/history.cjs
node tests/history-tabs.cjs
node tests/performance.cjs
node tests/follow.cjs
node tests/clef.cjs
node tests/poly.cjs
node tests/parts.cjs
node tests/tour.cjs
node tests/cuts.cjs
node tests/mix.cjs
node tests/timeline.cjs
node tests/project.cjs
node tests/lessons.cjs
node tests/splice.cjs
node tests/project-save.cjs
node tests/smart-save.cjs
node tests/drag-project.cjs
node tests/browser-audio.cjs
node tests/render-browser.cjs
node tests/remote-only.cjs
# Android SDK platform and build tools 35
bash android/build.sh
# macOS with Xcode
bash ios/build.sh
```

The Smart fix tests intercept the API or simulate the native bridges. They
use no live credentials or credits. To run the full suite, open **Actions → Tabulate mobile builds → Run workflow**
and check **diagnostics**. This also exercises the Android input on an emulator
and feeds synthetic samples through the iOS bridge on a simulator. Diagnostic
runs cannot publish. Normal pushes package Android and iOS in parallel.
Include `[build-only]` in a commit message to build both artifacts without
publishing the APK. Only the master release job
can use the private per-package Android signing record. Bump the version code
on every new release. The Apple device artifact needs personal provisioning.
Use the verified IPA from the same revision on the unlisted iOS page.
Keep developer certificates, device profiles and signed family packages private.
