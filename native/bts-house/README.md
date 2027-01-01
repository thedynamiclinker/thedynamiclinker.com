# BTS House releases

[CEO](https://ld0.org/yhwh/android/mobile/#bts-house) · [COO](https://ld0.org/yhwh/ios/#bts-house) · [Web app](https://ld0.org/bts-house/)

## Android

Follow the [Android build instructions](android/README.md). The original CEO release was 1.1, build 2. Keep its package and signing identity. From 1.2 onward the game runs independently of the soundtrack. The songs download in the background when the player opens BTS House with music enabled.

For each newer signed APK, use a hosted workspace with Android build tools, OpenSSL and `ANDROID_HOME`. Run `python3 native/bts-house/prepare.py SIGNED.apk` from the hub. The helper validates the package, signer and version before sealing the APK with the publisher’s public transport certificate. Commit the complete `releases/android/bts-house/` directory to master. Keep the raw APK, audio files and all private keys out of Git.

The release job verifies the transport, package, original signature and version, serves the APK from both domains and triggers a catalog refresh. The Android signing key is never needed to republish. Keep the first version and signer in the Update All baseline.

## iPhone and iPad

The hosted Mac rebuilds the standalone app from the published game snapshot when the shared games, shell or Android release marker changes. A newer archive advances the same personal-signing link and queues the family publisher. Signed family links and Update All become available to invited devices when Apple provisioning succeeds. See [family signing](../../tools/ios-family.md).

The Safari edition checks for newer snapshots at launch and activates them after the last window closes. The web and iOS builds use the shared games and load music on demand. Each installation keeps its own progress.

To retry both publishers, select **BTS House** in [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml). Android rechecks the latest signed package. The iOS job produces a new device archive.

## Soundtrack

Both apps fetch the same numbered tracks from Cloudflare at `/bts-house/score/v1/0.mp3` through `5.mp3` on ld0.org and thedynamiclinker.com. These are publicly reachable media URLs. Keep the versioned files immutable. Native apps verify and cache each track privately. The browser worker also verifies and caches complete files on demand. No track belongs in an install bundle or a game update.

The existing release job checks and publishes the sealed score separately from the APK. The original v1 input was prepared with `python3 native/bts-house/prepare-score.py DIRECTORY` using the six named MP3s in playlist order. A future replacement needs a new path version and matching hashes in the players, workers and publisher.
