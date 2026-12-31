# Wobot

Wobot combines the Android client from [Freefall 0.28.0](https://github.com/colonelpanic8/freefall/tree/cb284a88fc5c57250c62a48f1bab03c9db11e91e/android) with the [Shizuku 13.6 manager and server](https://github.com/RikkaApps/Shizuku/tree/b844bc491f1790c72328e1a8e5b2349f8978f0ea) and [Shizuku API 13.1.5](https://github.com/RikkaApps/Shizuku-API/tree/a27f6e4151ba7b39965ca47edb2bf0aeed7102e5). The phone needs one APK. Install the optional companion on a Wear OS watch separately.

## First start on Android

1. Open **Tools**. For wireless setup, connect to Wi-Fi, enable Developer options and Wireless debugging, then choose **Pair**. Keep the Android pairing dialog open and enter its six digits in the Wobot notification. Tap the success notification to start. If notifications are blocked, choose **Split screen**, keep Wobot and Settings side by side and enter the six digits in Wobot. You can also start from a trusted computer using the exact USB command in Tools, or use root on a rooted phone.
2. Go back. **Test hands** binds the control helper locally. This test needs no ChatGPT login. It does not share the screen.
3. Connect your own ChatGPT account with Skydive access. Grant drawing and microphone permissions if needed. Turn the mic off for typing only. Start only when you want to share. **End** ends a live session. **Tools → ⋮ → Stop phone control** stops the local service for every authorized app.
4. Use the gear for Portal, the virtual display, assistant setup and TV pairing. Uncheck **Grug** for the full dashboard and standard terminology. Review the notification and locked-device options before enabling them. A virtual display still uses your Android user and signed-in apps.

Wireless debugging is used at startup. Binder can keep working without a Wi-Fi connection. Use **Test hands** after switching to cellular to check your phone. Skydive needs internet. A reboot or vendor power management can stop the local service. If the service stops off Wi-Fi, USB and root are the other supported startup paths. Wobot does not open a network ADB listener or change debugging policy.

## Other devices

On iPhone and iPad, type or dictate a question, optionally choose a screenshot and tap **Ask Wobot**. The answer can be read aloud. Cross-app control and Shizuku are Android features. The QR button sends a draft to another device. Anyone with the QR or link can read its text. The website removes the draft fragment from browser history and keeps it out of HTTP requests. Ancestral's phone also offers connected GPT and local game shortcuts. A deep link only proposes editable text.

## Release

Run `bash native/wobot/build.sh` from the hub checkout on Linux with JDK 21 and the Android SDK. The script fetches exact revisions into a temporary workspace. The source patches in `manager.py` and `phone.py` preserve the two upstream Gradle toolchains, combine the AARs into one phone package and keep the companion on the same ID. A clean checkout is required for each transform. Build the iOS app with `bash native/wobot/ios/build.sh` on a Mac with Xcode. The hosted workflow builds without signing credentials, then signs on isolated jobs.

The fork uses its own identity, permission namespace, service name, configuration and artwork. Existing apps that target the official manager by package or signing identity may need the original Shizuku. The server recognizes compatible clients by metadata and independently checks authorization. The original licenses and change notices ship in the APK under assets/licenses. Open **No Wi-Fi? → Freefall & Shizuku licenses** to read them.

Use a fresh, English, Android 15 x86_64 emulator for `bash native/wobot/smoke.sh native/wobot/Wobot.apk`. The smoke test signs a disposable build, checks both Grug and regular settings, exercises pairing setup with and without notifications, uses the USB-equivalent local ADB path, turns Wi-Fi off, checks a fresh connection, tests draft confirmation and stops the service. It uses no real account. Device pairing, live Skydive sessions, vendor-specific power behavior, Wear OS and actual iOS installs require separate on-device tests.
