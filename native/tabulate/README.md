# Tabulate

A mobile recording and score editor for melodies, guitar and percussion.
The browser version is at https://ld0.org/yhwh/ios/tabulate/. The same files
are bundled into Android and iOS. Recording, pitch tracking, basic editing,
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


- **Sheet music** follows one sung, hummed or played line. Use **Guitar tab**
  for picked notes on a standard six-string guitar. The same pitch has several
  possible fingerings. Tap a number to change its string.
- **Percussion** follows attacks on one rhythm line. Select it before recording.
- **Single part** follows one line. **Multiple parts** estimates up to four
  pitched lines, even in a mono recording. Leave **Instrument hints** on Auto
  or specify a number of parts and any instruments you recognize. The tracker
  uses pitch range, tone, continuity and stereo position to group notes.
  **Full score** aligns all parts at concert pitch. Choose an individual part to
  listen, correct the notes, change its clef or export just that part.
  **Find parts** retries on a saved recording and keeps both scores in History.
  Clear, separate melodies work best. The app estimates notes and synthesizes
  playback. It cannot isolate each performer's original audio.
- Drag across notes or frets to select a phrase. You can also select a
  single note and choose **Sing replacement**. Sing one note at a time.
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

## Find a take and build an arrangement

Tap **History** beside **Studio** to see your recordings and scores.
Your search, filter and position stay in place when you switch back
from the score. In Studio, **All takes** opens the unfiltered list.
Each row shows a timestamp, estimated key, and the first five notes. Star favorites, rename them or search by the opening pitches, such
as CDEFG. **Original** plays the recording and **Play score** plays the
written notes. Use **Make project** to keep earlier versions as you edit.
Restoring an older version also keeps the current version.

Tap **Pure tones** under the score to hear a different instrument or
arrangement. Swing trio adds a bass line, chords and brushed drums.
Chamber orchestra adds strings and woodwinds. The accompaniments are
estimates generated locally. They leave the written notes untouched.
In a project use **+ Instrument** to double your melody or copy a line
from another saved take. Offset the start by beats, mute or remove
individual parts. Use **Save score audio · WAV** in the export panel
to save a stereo performance with the current sounds and playback speed.
MusicXML exports the written score without these extra playback parts.

## Edit a performance

Open **Tutorials** for ten guided lessons. Each walks through the actual
controls and stays visible while you try them. Try a splice on the Moonlight
demo to replace the speech from 21 to 27 seconds with a clean phrase.

In **Project tracks**, drag across the waveform or notes. Select **Replace
passage** and record, import or choose a saved clip. Trim the donor, then
listen to the transition before applying. Fit keeps the old duration.
Replace moves later material on that track. You can also use a sung guide
for the score or to retune the recording. A guide works best on a single,
clearly pitched line. Hearing an artifact? Undo, shorten the selection and
try again. Sources stay available when you change a splice.

In History, drag a recording by its handle onto another take to layer them.
Tap the handle to choose a destination without dragging. In **Project tracks**,
drag a saved take onto **+ Add a track** or drop it on a waveform to preview
a splice. Select the replacement range first to target a specific passage.
Use Undo to reverse a change.

Layer recordings with **Add track**. Set the start of a track, pan, volume
and tone. Solo or mute parts and export the mix to stereo WAV. The project
score aligns parts for MusicXML. An arrangement can play the recordings
or render an instrument from the written notes. Undo and saved versions
preserve earlier choices. Export important mixes and keep source backups.

## Follow the notes

During **Original**, a soft highlight follows the detected notes at the time they
were recorded. During **Play score** it follows the arranged timing and
playback speed. Added accompaniment does not move the highlight. You can
seek in the recording, follow both lines of a duet, or use the smaller
score inside **Fix audio** when comparing previews. The highlight clears during
rests or when playback stops. **Follow** moves just the score. Scroll the
score yourself to pause and tap **Resume** to jump back. Toggle Follow in
the player or Settings. The app remembers your preference.

Tap the clef on the left of a staff or use **Clef** above it. **Auto**
weighs how long notes would need extra lines above or below each staff
and avoids frequent switches. **Treble clef** and **Bass clef** override
that choice for a part. They move the printed notes without changing the
pitches, fret numbers or sound. Each take and project version retains
its clef choices. MusicXML includes the chosen clefs. A shared note link
uses automatic layout.

## Storage and optional review

**Original** replays the whole performance. **Play score** synthesizes the
notes in the current part. A sung correction can change the score or
retune a copy. It preserves the original performance.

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

**Fix audio** renders a new copy from the original. Configure noise
reduction, piano filtering, note pitch, timing, volume and a time window.
Use the same preview position for both versions, then **Save fixed WAV**.
Signal processing runs locally, using a time-varying spectral filter and
the original pitch and time associated with each edited note. Speech may
remain audible. Filtering can soften attacks or change a nearby note.
Check by ear. **Restore original** in Fix up resets the selected score part.

## Smart fix

Record or import a performance. Open **Smart fix**, describe what to change
and tap **Submit**. Try “Play this melody on a school recorder” or “Turn
my taps into a hi-hat and extend it to 20 seconds.” The starting notation
mode can be Sheet music even for taps. **Try an idea** has example prompts.

For instrument changes, try “Replace my voice with a real tuba. Keep the
notes and timing. Make it three times as long.” Tabulate finds the pitch,
attack and accent of each note in a single sung, hummed or played line.
It plays samples at those times, varying the articulation and take where
available. The voice is removed. A repeat keeps the opening and closing
rests. Add “continuously” to join the musical phrases. **Instruments** lists
the banks and lets you import and name a note or a percussion hit. See
[recordings and credits](samples/README.md).

When the status shows **On this device · No upload**, no account or API
key is needed. Instruments outside their recorded range are transposed
and can sound less natural. Complex mixes can yield incorrect notes.
For more involved requests a connected model can select an instrument
or design an approximation. Explicit third-party or API upload choices
in the current edit still apply.

The model can design a sound with its own spectrum, shaped noise, pitch
changes, envelopes, effects, event sequences and layers. Sound names are
free text. The app also offers conventional cleanup and note correction.
Tabulate renders the model’s design locally. This is synthesized audio,
and realism depends on the design and the quality of the transcription.
The design renderer handles up to five minutes within memory and processing
limits. The score follows the main layer. Secondary harmonies and effects
are audible in the WAV. Some common edits also work offline.

Use **Play edit** and **Original** to compare. The new WAV and score are
saved together in **History**. **Open take** lets you keep editing and
**Export WAV** makes a standalone file. If saving fails, free space and
retry. Your original stays intact.

The gear offers three connections.

- **ChatGPT sign-in** on Android and iOS 15+ sends the request, note
  pitches, timing, strengths and detected attacks. The [plan connection](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
  cannot send raw audio or use hosted Code Interpreter.
- **Full recording · OpenAI API** sends the recording and request to
  OpenAI. Connect once in the app or in the current browser tab using a
  separate API key. Mobile stores it in the encrypted account store.
  The HTTPS web version keeps it in memory until you reload or leave the
  page. Use a trusted browser. API use is billed separately.
  New connections default to **Return a finished WAV**. The model uses
  [Code Interpreter](https://developers.openai.com/api/docs/guides/tools-code-interpreter)
  to process the samples in a fresh temporary container. The input is a
  lossless base64 encoding of WAV bytes. Other formats and large files
  are converted to a full-length mono WAV. The app retrieves edited.wav,
  requests container deletion and transcribes and saves the result. Tool
  charges apply. Keep Smart fix open during the request. Closing cancels
  the transfer. Remote work may still incur charges. The tool needs access
  to responses, containers and container files. Output must be a playable
  PCM WAV up to 8 MiB and 5 minutes. Very long recordings may need trimming.
  **Design the sound, render here** instead uses
  [audio understanding](https://developers.openai.com/api/docs/guides/audio-understanding)
  and the on-device sound engine. Turn off uploads or remove the key in
  the same panel. Signing out of the plan leaves this connection independent.
  For Astra, **Reasoning** defaults to Max. You can change it beside
  Submit. Tabulate remembers that choice on this device.
- **Advanced audio service** sends the full original to a trusted HTTPS
  service after confirmation. The included [optional relay](agent/README.md)
  returns a design. For services that render audio themselves, choose
  **Ask for a finished WAV** to send just the original and your words.
  Tabulate accepts a PCM WAV response, transcribes it and saves a new take.

**Activity** shows the request, upload status and outcome in plain language.
The last eight requests across takes are stored locally. **Clear activity**
removes entries for this take.

## Build and check

Run these from native/tabulate. The web source lives in one directory in Git.
Copy it into an empty web directory for local checks, as CI does.

```sh
cp -R ../../site/yhwh/ios/tabulate web
node tests/pitch.js
node tests/phrase.cjs
node tests/music.cjs
node tests/score.cjs
node tests/duet.cjs
node tests/repair.cjs
# With Playwright on the Node path and CHROME_PATH set to a Chromium executable
node tests/browser.cjs
node tests/duet-browser.cjs
node tests/selection.cjs
node tests/guide.cjs
node tests/original.cjs
node tests/plan.cjs
node tests/studio.cjs
node tests/history.cjs
node tests/history-tabs.cjs
node tests/performance.cjs
node tests/follow.cjs
node tests/clef.cjs
node tests/ensemble.cjs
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
node tests/drumfix.cjs
node tests/smart.cjs
node tests/agent.cjs
node tests/quickfix.cjs
node tests/smart-save.cjs
node tests/connected.cjs
node tests/instant.cjs
node tests/design.cjs
node tests/samples.cjs
node tests/drag-project.cjs
node tests/wave-return.cjs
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
