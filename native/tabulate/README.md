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

Layer recordings with **Add track**. Set the start of a track, pan, volume
and tone. Solo or mute parts and export the mix to stereo WAV. The project
score aligns parts for MusicXML. An arrangement can play the recordings
or render an instrument from the written notes. Undo and saved versions
preserve earlier choices. Export important mixes and keep source backups.

## Follow the notes

During **Original**, a gold box follows the detected notes at the time they
were recorded. During **Play score** it follows the arranged timing and
playback speed. Added accompaniment does not move the highlight. You can
seek in the recording, follow both lines of a duet, or use the smaller
score inside **Fix audio** when comparing previews. The box clears during
rests or when playback stops.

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

For example, record some taps in **Percussion**, tap **Smart fix**, type
“Make it sound like a hi-hat” and choose **Submit**. Listen with **Play
fixed**. **Play original** starts at the same point. To try another sound,
choose **Drum kit** or **Bass guitar** and render again. The renderer uses
the performance's timing and accents. The agent can also specify a pitch
pattern or mix the new sound with the recording. **Save fixed WAV** writes
a separate file. Instrument replacement is optional.

- With the standard ChatGPT connection, the app sends text instructions
  and score events, including timing and available pitches. The plan
  connection cannot upload audio. Sign in through the system browser on
  Android or iOS 15+. Use the gear to change the model. Plan limits apply.
  The web app and older Apple devices offer a copyable request.
- **Attach recording** selects the full original file, including anything
  audible in the background. Choose **Another app** to share it with the
  instructions and paste back a JSON reply. Check the destination before
  sending. The share sheet cannot tell Tabulate whether delivery succeeded.
- **My audio agent** sends the recording and instructions by HTTPS after
  confirmation. This requires an operator-configured service. See the
  [optional audio agent](agent/README.md) for setup, format limits and
  separate API charges. Only use a service you trust.
- **What will be sent?** shows the request before submission. **Activity**
  keeps up to five recent requests across takes on this device, including
  the instructions, file status, returned plan and rendering messages.
  Use **Clear activity** to remove entries for the current take.

Tabulate checks the response against a fixed set of edits, renders locally
and asks before applying note changes. Listen before saving.

## Build and check

Run these from native/tabulate. The web source lives in one directory in Git.
Copy it into an empty web directory for local checks, as CI does.

```sh
cp -R ../../site/yhwh/ios/tabulate web
node tests/pitch.js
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
