# Mobile releases

Push the app change to its shipping branch. Routine builds package the app
and check the output. The publishers still check identity, signing and the
download. Use the existing app-specific release instructions for version
bumps, pins, signed downloads and private family installs.

## Automatic publication

The Android catalog at /yhwh/android/mobile/ renders from the same verified package
records as updates.json. The original eight records stay in apps so older devices
can update Cloud or Mobile. Later packages go in additionalApps. Refresh runs after
release workflows and checks for changed Cloudflare downloads every five minutes
as a fallback. GitHub may queue scheduled checks. Unchanged packages use HEAD
requests. Only changed APKs need signature, version and digest verification.

- YHWH Mobile and Alarm stage successful Android builds from master. To publish
  immediately, set .github/mobile-source.txt or .github/alarm-source.txt to the
  source SHA. Alarm uses alarm.apk and its own stable identity. Leave
  yhwh-alarm.apk available to original local-key installations.
- For Weather, Health Original, Ancestral and Optimal, push an increased version
  to the shipping branch listed in public-android.py. Journal publishes from its
  release Worker. We Board and Cloud use the preview workflows below.
- For Ancestral, check the public Android publisher run summary for the live
  build transition, source commit, build run and signed APK hash. This record
  is written after both downloads verify. A later app-repo receipt can skip
  a short-lived build. The catalog refresh has its own result and timing.
- Nostalgia and DOS upload release outputs using the identity of their
  ld-downloads.yml workflows. Only the encrypted maker package, signed DOS APK
  and unsigned device archives can enter the staging bucket. The site publisher
  verifies them before promotion. Keep source trees and signing keys out of it.
- Tabulate and TouchRis 2 publish from builds in this repository. Device archives
  are promoted independently of Android. Other COO downloads use the existing
  rolling releases, site mirrors and app-specific publishers. Personal signing
  stays separate. An iOS package cannot be installed by Android Update All.

## Running the full checks

In the app repository, open **Actions**, select the platform workflow, then
**Run workflow**. Select the test option below. These runs leave the live
downloads alone. A manual run with the test option off can publish.

| App | Android | iPhone and iPad |
| --- | --- | --- |
| YHWH Alarm | Enable `full_tests` or run Check alarm controls on the emulator | Android only |
| YHWH Mobile, Health and Weather | Enable `diagnostics` | Enable `diagnostics` |
| YHWH Cloud and We Board | Enable `full_tests` | Enable `full_tests` |
| Nostalgia | Enable `emulator` in Nostalgia Maker | Leave `simulator` enabled |
| Optimal | Run Optimal Android for the desired branch | Leave `simulator` enabled |
| Tabulate | In this repo enable `diagnostics` in Tabulate mobile builds for both platforms | Same run |
| TouchRis 2 | Run TouchRis 2 native crossplay in this repo for both platforms | For screenshots enable `diagnostics` in Build TouchRis 2 for iOS |
| DOS/Loom | The hub takes the signed APK directly | Enable `diagnostics` in Build DOS for iOS |
| Ancestral | Run Ancestral Android in the app repo | Use its simulator run |

**Focused Android checks** in We Board also runs the keyboard, agent or
dictation checks separately. **Mobile site diagnostics** in this repo
checks iOS family installs and TouchRis, including a live two-domain game.
Neither workflow deploys the site.

## We Board and YHWH Cloud

Push app changes to `master` in `new-human-shell/the-we-board` or
`new-human-shell/yhwh-cloud`. For immediate publication, update the matching
SHA in `.github/android-previews.json` on this repo's `master` as soon as
the app push starts. The hub waits for the matching build outside the
shared publisher lock. Only a successful Android preview **push** at the
current source head is eligible. A manual test build is never a candidate.

The publisher signs the APK, checks both domains and refreshes Update All.
**Publish Android previews** can also be run after a build. A scheduled
check every five minutes remains as a fallback. GitHub may delay it or
disable it after prolonged inactivity.

Keep the **LD Android Preview Signing** KV namespace private and unbound
to public Workers. It holds each app's signing record and last verified
version. Keep both existing APK Workers. For a rollback revert the app
source and push a fresh build with a higher version code.
