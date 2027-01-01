# BTS House releases

[CEO](https://ld0.org/yhwh/android/mobile/#bts-house) · [COO](https://ld0.org/yhwh/ios/#bts-house) · [Web app](https://ld0.org/bts-house/)

## Android

The first CEO release is the signed offline 1.1 APK, build 2. It includes the six recordings. Keep its original package and signing identity. Both the APK and its embedded assets can be downloaded by anyone with the CEO link.

For each newer signed offline APK, use a hosted workspace with Android build tools, OpenSSL and `ANDROID_HOME`. Run `python3 native/bts-house/prepare.py SIGNED.apk` from the hub. The helper validates the package, signer and version before sealing the APK with the publisher’s public transport certificate. Commit the complete `releases/android/bts-house/` directory to master. Keep the raw APK, audio files and all private keys out of Git.

The release job verifies the transport, package, original signature and version, serves the APK from both domains and triggers a catalog refresh. The Android signing key is never needed to republish. Keep the first version and signer in the Update All baseline.

## iPhone and iPad

The hosted Mac rebuilds the standalone app from the published game snapshot when the shared games, shell or Android release marker changes. A newer archive advances the same personal-signing link and queues the family publisher. Signed family links and Update All become available to invited devices when Apple provisioning succeeds. See [family signing](../../tools/ios-family.md).

The Safari edition checks for newer snapshots at launch and activates them after the last window closes. The web and iOS builds use the shared games without the Android-only recordings. Each installation keeps its own progress.

To retry both publishers, select **BTS House** in [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml). Android rechecks the latest signed package. The iOS job produces a new device archive.
