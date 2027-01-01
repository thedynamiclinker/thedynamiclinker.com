# YTDL for Android

Share an HTTPS video link to YTDL or paste it in the app. A download starts
only after you tap Download. Use content you have permission to save.

- **Video** uses the standard yt-dlp selection, like `y`.
- **MP3** extracts audio with FFmpeg, like `yy`.
- **Best video** explicitly selects `bv*+ba/b`, like `Y`. This often selects
  the same streams as the automatic default.
- The filename defaults to the video title with lowercase letters and hyphens.
  Turn off cleanup to retain case and spacing. Add a prefix or replace the
  title. Android supplies the actual extension and handles name collisions.

One item downloads at a time. A private temporary copy is published to
**Downloads/YTDL** only when complete. Leave enough space for both copies and
any conversion files. Cancel from the screen or the foreground notification.
Notification permission is optional. The app keeps the last format and cleanup
choice and a reference to the most recent completed file.

## YouTube

The phone runs the bundled yt-dlp locally with its standard user agents and
YouTube clients. It normalizes individual video links, spaces requests and
refreshes a failed media URL once on a media HTTP 403. **Details** shows
the engine version, attempt count and reason for failure without the URL
or account data. A sign-in prompt can also occur on a public video.

- To use your account, tap **YouTube** or **Connect YouTube** after a sign-in
  request. Choose a local Netscape-format cookies.txt file for youtube.com
  only. The [yt-dlp guide](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)
  explains how to make one. Never share the file. Delete the original after import.
- Android isolates the browser profile. A Google or ChatGPT login does not
  give yt-dlp a YouTube session. Using a session with yt-dlp may result in
  account restrictions. Use it only for videos you can access and save.
- By default a saved session is used only on a YouTube sign-in request.
  To match an always-signed-in terminal wrapper, tap **YouTube** and check
  **Use my account first**. Replace the session if it expires. **Disconnect**
  deletes the saved copy and key on this device, leaving your browser alone.
- YTDL rejects mixed-site exports, uses Android Keystore encryption in private
  non-backup storage and passes cookies in memory only for direct YouTube
  video URLs. It never reads browser storage or sends cookies to ld0.org.
  DRM, region limits, rate limits and CAPTCHA prompts stop the transfer.

## Build and verify

On Ubuntu with Java 17 or 21, Python 3, curl, dpkg, Android platform 35 and
build-tools 35.0.0, run from the repository root

```sh
bash native/ytdl/build.sh /tmp/ytdl-unsigned.apk
python3 native/ytdl/tests/smoke.py /tmp/ytdl-unsigned.apk
```

The first step runs Java and offline yt-dlp session tests and builds a zip-aligned, unsigned APK for
arm64-v8a and Android 10+. Set ANDROID_HOME or supply ANDROID_JAR and
BUILD_TOOLS. The release workflow signs the APK. Dependencies cached in
YTDL_CACHE are SHA-256 checked on every build.

The smoke test uses host Python 3.11+, OpenSSL, FFmpeg and ffprobe. It starts
a loopback HTTPS server with a short generated sample, runs the packaged
downloader and cancellation launcher with each preset and inspects the resulting
streams. The temporary test certificate applies only to this disposable test
environment. The test does not exercise the Android UI or a live media provider.

## Runtime sources

The exact downloads and checksums are in [build.sh](build.sh). To update
extractors, bump the pinned yt-dlp and matching EJS wheels, run both checks,
then bump the Android release version. There is no remote code updater.

- [youtubedl-android](https://github.com/yausername/youtubedl-android)
  0.18.1 Android native components, including Python, QuickJS and FFmpeg.
  See the upstream [Python](https://github.com/yausername/youtubedl-android/blob/master/BUILD_PYTHON.md)
  and [FFmpeg](https://github.com/yausername/youtubedl-android/blob/master/BUILD_FFMPEG.md)
  build instructions. GPLv3 text is included in the runtime notices.
- [Termux libwebp](https://github.com/termux/termux-packages/tree/master/packages/libwebp)
  1.6.0 for Android devices with 16 KB pages. The APK includes the package notice.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp), [yt-dlp-ejs](https://github.com/yt-dlp/ejs)
  and [certifi](https://github.com/certifi/python-certifi). Distribution metadata
  and included license files are preserved with the Python packages.
