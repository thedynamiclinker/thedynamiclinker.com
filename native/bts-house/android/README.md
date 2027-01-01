# BTS House for Android

The standalone game uses the existing `org.rootenterprise.btshouse.offline` package and WebView origin. Back, tickets and saved levels persist across signed updates. The game runs offline. Music needs a connection the first time each song plays. The app checks track lengths and SHA-256 hashes before storing recordings in its private, backup-excluded directory.

## Building

Use JDK 21, Android SDK platform 35 and build tools 35.0.0 with `ANDROID_HOME` set. Build from the repository root with Python 3, Bash and zip installed.

```sh
bash native/bts-house/android/build.sh
```

The default input is the shared snapshot under `site/yhwh/ios/ancestral`. Set `ANCESTRAL_ASSETS` to the absolute path of `app/src/main/assets` in a matching Ancestral checkout for a coordinated release. Set `OUTPUT_APK` to override the default `native/bts-house/android/BTS-House.apk` output.

## Releasing

Increase both Android version fields in the manifest. Use the original private signing directory outside Git via `BTS_SIGNING_DIR` when building the release. Omitting it produces an unsigned test build. The build checks the permission list and verifies that the APK contains the expected game files and no MP3s.

Verify the same-signer upgrade, saved progress, playlist, mute and replay with the network switched off. Follow the [BTS House publishing steps](../README.md) to seal the signed package and update the Android release. Keep the signer and raw APK out of the repository.
