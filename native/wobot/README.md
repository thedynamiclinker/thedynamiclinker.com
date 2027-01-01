# Wobot

## Wobot Local for iPhone

Wobot uses [Mobile Dive 1.0 (45)](https://github.com/PallavAg/mobile-dive/tree/bef38f141ced1b81f2e3dc215d571140e64e5d50) to open apps, tap, scroll and type by voice. Speech and screen processing run on the iPhone. You need iOS 27 or later, at least 8 GB of memory and 9 GB of free storage for setup. No AI account is required.

1. On your registered iPhone, open the private family invite in Safari. Tap **Install Wobot** on the [COO page](https://ld0.org/yhwh/ios/#wobot) and confirm in iOS. Use the same invite to update in place. Tap **Install Wobot** again or use **Update All**. **Tools → Check for updates** returns to this page.
2. On trusted Wi-Fi, open Wobot and tap **Pair this iPhone**. Approve Wobot under **Settings → Privacy & Security → Developer Mode**. If prompted, restart, unlock, confirm and pair again.
3. Tap **Check connection**. Allow Wobot’s local VPN for phone control. It can interrupt another VPN, so check yours afterward. Follow the prompts for Apple’s control files and the 2.6 GB model. Setup can take several minutes and may also download speech files. Apple may receive device identifiers to approve the control files.
4. Tap **Start**, turn on **Microphone** and choose **Share Entire Screen**. Try “Open Calculator” and then “Go home.” For **Type only**, switch off **Mic on when start**, type your request and tap **Start**. Repeat the sharing step each session. Tap **End** in Wobot or use the iOS sharing indicator to stop.

Watch each step. Wobot sees the entire shared screen, including notifications, and may tap the wrong control. Stop sharing before entering passwords or payment information. Wobot keeps no transcript or action history. Apps you control can still send messages and other data online.

## Android and Wear OS

Wobot combines the Android client from [Freefall 0.28.0](https://github.com/colonelpanic8/freefall/tree/cb284a88fc5c57250c62a48f1bab03c9db11e91e/android) with the [Shizuku 13.6 manager and server](https://github.com/RikkaApps/Shizuku/tree/b844bc491f1790c72328e1a8e5b2349f8978f0ea) and [Shizuku API 13.1.5](https://github.com/RikkaApps/Shizuku-API/tree/a27f6e4151ba7b39965ca47edb2bf0aeed7102e5). The phone needs one APK. Install the optional companion on a Wear OS watch separately.

## First start on Android

1. Open **Tools**. For wireless setup, connect to Wi-Fi, enable Developer options and Wireless debugging, then choose **Pair**. Keep the Android pairing dialog open and enter its six digits in the Wobot notification. Tap the success notification to start. If notifications are blocked, choose **Split screen**, keep Wobot and Settings side by side and enter the six digits in Wobot. You can also start from a trusted computer using the exact USB command in Tools, or use root on a rooted phone.
2. Go back. **Test hands** binds the control helper locally. This test needs no ChatGPT login. It does not share the screen.
3. Connect your own ChatGPT account with Skydive access. Grant drawing and microphone permissions if needed. Turn the mic off for typing only. Start only when you want to share. **End** ends a live session. **Tools → ⋮ → Stop phone control** stops the local service for every authorized app.
4. Use the gear for Portal, the virtual display, assistant setup and TV pairing. Uncheck **Grug** for the full dashboard and standard terminology. Review the notification and locked-device options before enabling them. A virtual display still uses your Android user and signed-in apps.

Wireless debugging is used at startup. Binder can keep working without a Wi-Fi connection. Use **Test hands** after switching to cellular to check your phone. Skydive needs internet. A reboot or vendor power management can stop the local service. If the service stops off Wi-Fi, USB and root are the other supported startup paths. Wobot does not open a network ADB listener or change debugging policy.

## Pause and resume on Android

Say **“Pause”** by itself while Wobot is listening on your phone, type it, or tap **Pause** in Wobot. Look for **You paused Wobot**. Wobot stops sharing your mic and screen and stops issuing phone actions. A tap already sent may finish. A separate screen recording keeps running. Voice recognition can miss words, especially if you speak over a reply. Use the button if you don't see the pause.

Tap **Resume** in Wobot. The mic is off while paused, so saying “resume” won't wake it up. Resume keeps the same live chat, asks Wobot to check the screen and continue unfinished work, and waits for a fresh screen before allowing new phone input. A timeout or lost connection can still end the chat.

## Opening apps and handling a blocked step

**CEO downloads** opens the Android app list in your browser. **Update All** opens YHWH Cloud, or takes you to its download if you need it. Both work without starting a voice session. With the composer available, type or dictate “Open the CEO page”, “Install ABC House” or “Open https://ld0.org”. Wobot opens an exact shortcut locally when idle or waiting for you. Android and the browser handle installation and any required approvals. In live chat ask Wobot for the link as usual.

**Your turn** means the previous chat stopped. A safety block, a request for confirmation or a protected screen can cause this. The last reply and action list stay visible for review. Wobot stops sharing the screen and microphone and discards the old commands. Review the screen yourself. For an install, follow Android’s prompt. Open Wobot and tap **New chat** or send a new request. Wobot never replays the old request. After 10 idle minutes the session ends. An independent screen recording continues until you stop it.

## Saving a diagnostic history

Open **Settings → Log → History**. **Share all** attaches the retained history as text, or a ZIP above 15 MiB. **Save** writes a text file to a folder you pick. **Live** shows the current process only. End a running chat before exporting. You can also export at **Your turn**.

History is private to this installation and survives restarts and upgrades. The oldest segment rotates out at 64 MiB. Records include UTC time, app version, session and request IDs when known, steps, permission results, errors and crash diagnostics. On Android 11 and later the next launch also checks Android’s last process exit reason.

**Save request snippets** starts on. It keeps short submitted excerpts and approximate English transcripts from the already active phone microphone. Recognition can miss or mishear words. The diagnostic log saves no audio, video or screenshots. Common secrets are filtered but personal details can remain. Review the file before sharing it. Turn off snippets to stop saving request text, and use **Clear** to delete saved history. Sharing is manual.

## In Ancestral

With Wobot for Android 0.3.0 or newer installed, phone control runs in the
game’s task. The pixel dashboard uses Wobot’s existing account, live session,
voice, manager and permissions. Tap **◀ Ancestral** to return to the game.
Use **End** before leaving to stop an active session. Opening the dashboard
alone never starts a session. A proposed draft still asks before replacing
your words. Only the draft and display options enter Wobot. Ancestral gets
no session data or control interface.

## Record a walkthrough on Android

1. In a live session with the **phone** microphone, say **Start recording**. If another app is open, tap Wobot’s notification. You can also tap **REC** in the dashboard or submit the same words by typing or dictation. Live command recognition works locally in English and can miss a request. Use REC if you do not see the prompt.
2. Read the review, choose **Continue**, and approve Android’s screen picker for this recording. Choose **Entire screen** to show movement between apps. Messages and notifications may be visible. Picking one app limits the video to its window. Cancel or go back to leave without recording.
3. Return to the shared app so your existing voice session can keep listening. Wobot pauses the main screen session while its dashboard and consent screens are open. A muted, paused or ended session supplies no microphone sound. Wobot never starts a microphone just to record.
4. Say **Stop recording**, tap **Stop** next to Settings or **Stop and save** in the notification, or stop sharing in Android. This leaves your conversation running. Ending the conversation alone leaves the screen recording on.
5. **Play video** or **Share video** opens the latest MP4. Android 10+ also saves it in **Movies/Wobot**. On earlier Android versions the video stays in Wobot’s own Movies folder. No video is sent automatically.

The recorder mixes the authorized WebRTC mic buffer before voice interruption filtering, Android speech synthesis callbacks for Wobot’s replies and, on Android 10+, playback that other apps permit. Use the phone mic for a walkthrough. A watch mic is separate. Protected pictures can appear black. Calls, apps that opt out, another Android profile and engines that omit synthesis samples can leave gaps in the sound. Headphones help avoid acoustic echo.

## Spoken replies

When the live microphone is on, talk over Wobot to stop the voice and continue the same conversation. Typing a follow-up or starting dictation also stops playback. **Stop and start a new chat** cancels the work and resets the conversation. An **Interrupt** action on other controls also resets the chat. **End** closes the session.

Under **Settings → Voice assistant → Choose voice**, tap a voice and **Listen** to preview it outside a session. Automatic prefers installed, higher-quality voices that match the speech engine’s language. The watch uses its own installed voices.

Android and Wear OS use [WebRTC VAD](https://github.com/gkonovalov/android-vad) locally on the existing microphone stream. While speaking, Wobot holds back outgoing audio, checks for its own echo, and keeps up to 140 ms of microphone audio in memory for the start of an interruption. Muting or ending the session clears the buffer.

## Other devices

The website’s QR button sends a draft to another device. Anyone with the QR or link can read its text. The website removes the draft fragment from browser history and keeps it out of HTTP requests. Ancestral's phone also offers connected GPT and local game shortcuts. On Android a deep link only proposes editable text. On iPhone you can review a draft in Type only. Opening a link never starts a session.

## Release

For iPhone, run `bash native/wobot/ios/build.sh` from the hub checkout on a Mac with Xcode 27.3, Homebrew and rustup. The script fetches the pinned Mobile Dive source, applies `ios/local.py` to remove cloud providers, `ios/typeonly.py` for the mic switch and `ios/prepare-local.py` for the Wobot identity and removal of WebRTC, then runs the upstream preparation and builds the app. It checks the unsigned package for the local VPN and Control Center extensions and the bundled notices. The family workflow handles signing separately.

Run `bash native/wobot/build.sh` from the hub checkout on Linux with JDK 21 and the Android SDK. The script fetches exact revisions into a temporary workspace. The source patches in `manager.py` and `phone.py` preserve the two upstream Gradle toolchains, combine the AARs into one phone package and keep the companion on the same ID. A clean checkout is required for each transform. The hosted workflow builds without signing credentials, then signs on isolated jobs.

The fork uses its own identity, permission namespace, service name, configuration and artwork. Existing apps that target the official manager by package or signing identity may need the original Shizuku. The server recognizes compatible clients by metadata and independently checks authorization. The original licenses and change notices ship in the APK under assets/licenses. Open **No Wi-Fi? → Freefall & Shizuku licenses** to read them.

Use a fresh, English, Android 15 x86_64 emulator for `bash native/wobot/smoke.sh native/wobot/Wobot.apk`. The smoke test signs a disposable build, checks recording review and cancellation in both dashboards, checks both Grug and regular settings, exercises pairing setup with and without notifications, uses the USB-equivalent local ADB path, turns Wi-Fi off, checks a fresh connection, tests draft confirmation and stops the service. It uses no real account. Device pairing, live Skydive sessions, vendor-specific power behavior, Wear OS and actual iOS installs require separate on-device tests.

## Speech checks

From this directory, run the Kotlin tests with a local compiler and JRE.

```sh
out=$(mktemp -d)
kotlinc BargeIn.kt SpokenReplies.kt tests/*.kt -d "$out"
for test in BargeInTestKt VoiceTestKt; do
    kotlin -classpath "$out" "io.github.colonelpanic8.freefall.speech.$test"
done
```

For a device check, start a long spoken reply, let it play on speaker, then interrupt with a short follow-up. Check that the first word arrives, the old reply stays quiet, and the next one plays. Repeat with a headset and the watch. Mute the microphone and check that speech no longer interrupts playback. Test typing and dictation separately.

## Session and journal checks

The overlay updates the pinned Android session tests. After preparing the project, run `bash gradlew :app:testReleaseUnitTest --tests "*SkydiveAgentTest" --tests "*SkydiveCommandsTest"` from the prepared Android directory. These tests exercise blocks, handoff, new submissions, expired waits, protected screens and stale commands with a fake peer.

From this directory, test storage and link resolution offline.

```sh
out=$(mktemp -d)
javac -d "$out" diagnostics/JournalStore.java tests/diagnostics/JournalStoreTest.java
java -cp "$out" io.github.colonelpanic8.freefall.data.JournalStoreTest
kotlinc LinkRequests.kt tests/diagnostics/LinksTest.kt -d "$out"
kotlin -cp "$out" io.github.colonelpanic8.freefall.LinksTestKt
```

## Recording checks

With Android SDK and AndroidX Core classes on the compile path, run the timing and PCM tests from this directory.

```sh
out=$(mktemp -d)
kotlinc -cp "$ANDROID_JAR:$CORE_JAR" recording/RecordingAudio.kt recording/RecordingWriter.kt tests/recording/*.kt -d "$out"
for test in ClockTestKt MixerTestKt CommandTestKt; do
    kotlin -cp "$out" "io.github.colonelpanic8.freefall.recording.$test"
done
```

The opt-in [recording-test] build on the hosted emulator exercises Android’s picker, cancellation, a short recording, stop and local MP4 track verification on a fresh, signed-out device.

On a phone, cancel Android’s picker once and check that no movie appears. Then start a full screen recording during a call with Wobot. Ask it to open a media player, play a capture-enabled clip, interrupt a spoken reply, briefly mute and unmute Wobot, and stop the recording. Check the local movie for both voices, the muted interval, playback and timing. Test a second recording stopped by Android and confirm the call stays usable.
