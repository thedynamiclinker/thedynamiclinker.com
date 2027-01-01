# Family iPhone and iPad releases

[COO installs](https://ld0.org/yhwh/ios/) · [Maintainer controls](https://ld0.org/yhwh/ios/todo/#setup) · [Builds](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml)

The personal YHWH Health journal keeps its own Apple identity, profiles, invite, Worker and release pipeline. The other 17 apps use one dedicated Apple Distribution identity on the approved family team. No App Store submission is involved.

## Release from any device

Push the app change. The app's hosted build publishes a device archive. The hub queues signing when it imports an archive and also checks all 17 sources every six hours. For immediate pickup open [COO family iOS](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml) and choose **Run workflow** on master. You can close the tab.

Open the existing family invite once in Safari on an enabled iPhone or iPad. Tap **Install** beside the app. On future visits use [COO](https://ld0.org/yhwh/ios/) and **Check again**. The journal invite is independent. If the family invite is lost, an authorized maintainer can locate the folder containing the active multi-app releases.json in the hub's private FAMILY_IOS R2 bucket and append that folder's 32-character name to `https://ld0.org/yhwh/ios/#family=`. Anyone with the link can download packages that contain registered device identifiers. Keep it private.

### Update All on an iPhone

Install Wobot 1.1 or later from [COO setup](https://ld0.org/yhwh/ios/#setup-updates) in Safari on an enrolled iPhone with iOS 27 or later. Install over the existing copy. On this page, copy the family invite and open Wobot. Go to **App updates → Paste**. Optionally paste the Health journal invite under **Private invites** too. Treat the clipboard as private. Invites use separate device-only Keychain entries. Remove a link under **Private invites** to disconnect its publisher.

On trusted Wi-Fi, pair once if needed. Approve Wobot in **Settings → Privacy & Security → Developer Mode**. Tap **Update All**, let iOS add the local VPN and keep Wobot open. Pairing grants developer access to this phone. The local VPN may disconnect another VPN. Updates work independently of voice, screen sharing and the AI download.

After that, tap **Update All** on Wobot’s main screen. The button beside it opens settings and results. The website only opens the panel. **Review individually** keeps the Safari install flow for new apps, iPad and recovery.

The updater checks only the 17 catalog IDs below, ignores offloaded placeholders and upgrades in place. First use can refresh equal versions once because different signed packages can share a build number. Later checks use verified per-app receipts. Each publisher must supply an unexpired catalog entry, an exact manifest and the signed package’s SHA-256. The app checks the installed target again immediately before each upgrade. iOS enforces signing and provisioning. A failure for one app leaves the others eligible. **Stop** prevents further work, though iOS may finish a request already accepted. Wobot goes last and can close during replacement. Reopen it to check the installed build.

New app IDs must also be added to the allowlists in `native/wobot/ios/FamilyCatalog.swift` and `FamilyTransport.rs`. The hosted Mac runs offline Swift catalog tests before compiling the pinned on-device client. Use a registered test phone for a full release check. Make two older family apps available with saved data, leave a third uninstalled, update twice, verify the two builds and their data and confirm that the second pass skips them. Also test a missing journal invite and Wobot’s own update.

### Standalone BTS House updates

Open the family invite in Safari on a registered device and tap **Install BTS House**. The app checks for updates on launch and when returning to the foreground after five minutes. Choose **Install Update** and confirm in iOS. If you tap **Later**, the next launch can offer that release again. The existing app stays playable offline. Keep it installed to preserve its local data.

Each new device archive triggers signing. The signer adds a BTS House-only token to `BTSHouseUpdates.txt` in the private package, verifies it after export and publishes a separate feed. The signed build and profile must match the family release. The app checks the build number and the embedded profile, so it can offer a renewed profile even if the game version stays the same. The family invite stays out of the package. Automatic annual renewal requires the Apple team connection below.

### BTS Ideas updates

Open [BTS Ideas](https://ld0.org/bts-ideas/) in Safari or use the [COO page](https://ld0.org/yhwh/ios/#bts-ideas) for the native iPhone and iPad app. The hosted Mac packages the guide, its sources and puzzle from `site/bts-ideas` into `BTSIdeas-unsigned.ipa` for personal signing. The family publisher signs a separate copy when Apple provisioning succeeds, with an optional fallback profile in `COO_PROFILE_BTS_IDEAS` for an approved `COO_READY_APPS` entry. The family copy checks an app-specific feed using `BTSIdeasUpdates.txt`. Opening source links requires a connection. The guide works offline.

### Go Stroke Yourself updates

The [web app](https://ld0.org/go-stroke-yourself/) works without an invite. For native iPhone and iPad installs, use [COO](https://ld0.org/yhwh/ios/#go-stroke-yourself) on a registered device with the family invite. The hosted Mac bundles the web files for offline use and promotes a device archive for personal signing. Family signing adds an app-only token in `GoStrokeYourselfUpdates.txt` to the private package. The app checks for updates on launch and when you return after five minutes. Tap **Install Update** and confirm in iOS. You can also check inside the app. Install over the current copy to keep what you saved. Wobot's current 17-item catalog does not manage this app.

### Ancestral updates

Install the first update-enabled build from COO over the existing app. Later, open **Updates** in Ancestral and confirm installation in iOS. Use COO again if the app cannot reach its private update feed.

The hosted signer derives an Ancestral-only key from the family invite using HMAC-SHA256. It adds only that key to `AncestralUpdates.txt` in the private app before signing and verifies it after export. The separate feed contains the same signed package, its own manifest and an Ancestral-only catalog with the signed version and build number. Keep both links private. If the invite changes, install the next build through the new family invite. Changing the invite alone leaves previously issued downloads in storage.

## Connect Apple once

The distribution P12, password, family invite and initial validated profiles already live in the hub’s `coo-ios` GitHub environment. Both maintainers can run the workflow. Keep that identity and the existing invite. The provisioning service uses a separate **App Store Connect team key** for the same team. If the key is missing, either maintainer with the appropriate account permissions can add it in a browser.

1. Open [App Store Connect → Integrations](https://appstoreconnect.apple.com/access/integrations/api). Use an existing team key with provisioning permission or create one with sufficient access on that team. A new team API key does not change the app signing identity.
2. In [Cloudflare](https://dash.cloudflare.com/), choose **Workers & Pages → ld-coo-publisher → Settings → Variables and Secrets**. Save three entries of type **Secret**. Use `COO_APPLE_ISSUER_ID` for the issuer, `COO_APPLE_KEY_ID` for the key ID and `COO_APPLE_P8` for the full multiline PEM including the first and last lines. Save and deploy. The same names in the shared account Secrets Store also work if bound to this Worker. Keep these values out of chat, Git, logs and workflow inputs.
3. Run **COO family iOS**. It checks the distribution identity against Apple before changing anything, includes enabled family iPhones and iPads and reuses verified profiles. For new hardware, register the device with Apple. The next check picks up the change.
4. If Apple reports missing group membership, use the [assignment list](https://ld0.org/yhwh/ios/todo/#extensions). Assign the group to both the app and its extension. Enable HealthKit for each main Health target. Save, then rerun with **Recheck app and extension profiles** selected. A normal run never repeatedly issues profiles for a known missing assignment.

## What runs in the cloud

The publisher accepts GitHub's hosted master workflow identity. Only its `coo-ios` signing job can request a five-minute Apple token. The team key stays in Cloudflare. The job checks all 17 device archives, app identifiers, extension versions and profile entitlements. A hosted Mac signs embedded code first, exports with Xcode Release Testing and validates the result. Renewal starts 14 days before expiry using the same distribution key. Nothing revokes a certificate.

Initial profile secrets and `COO_READY_APPS` cover existing releases when Apple provisioning is unavailable. Fresh Apple profiles are selected independently of that list. A stale device list cannot replace newer profiles. Verified packages stay live if an update fails. Each live manifest, package digest and byte-range response must match before the catalog advances. The signing job reports the verified count, and the coverage job fails if any of the 17 are missing. The repository variable `COO_FAMILY_ENABLED` pauses signing and scheduled checks when set to `false`.

## Target inventory

| App key | Xcode project or source | Bundle ID |
| --- | --- | --- |
| wobot | Hub `native/wobot/ios` | org.ld0.wobot |
| ytdl | Hub `native/ytdl-ios` and its Share extension | org.rootenterprise.ytdl |
| tabulate | Hub `native/tabulate/ios` and `site/yhwh/ios/tabulate` | org.ld0.tabulate |
| touchris-2 | Hub: `site/yhwh/ios/TouchRis2-Xcode.zip`, scheme TouchRis2 | org.ld0.lanternduel |
| ancestral | `new-human-shell/ancestral`, ios/Ancestral.xcodeproj, scheme Ancestral | org.rootenterprise.ancestral |
| bts-ideas | Hub `native/bts-ideas/ios` and `site/yhwh/ios/BTSIdeas-unsigned.ipa` | org.rootenterprise.btsideas |
| go-stroke-yourself | Hub `native/go-stroke-yourself/ios` and `site/yhwh/ios/GoStrokeYourself-unsigned.ipa` | org.rootenterprise.gostrokeyourself |
| bts-house | Hub `native/bts-house/ios` and `site/yhwh/ios/BTSHouse-unsigned.ipa` | org.rootenterprise.btshouse |
| yhwh-mobile | `new-human-shell/yhwh-mobile` | org.rootenterprise.yhwhmobile |
| yhwh-health | `yhwhs-sacred-landfill/yhwh-health` | org.ld0.yhwh-health |
| yhwh-helth | `new-human-shell/yhwh-helth` | org.ld0.yhwh.helth |
| yhwh-journal | `new-human-shell/yhwh-health` | dev.rskottap.yhwhhealth |
| yhwh-weather | `new-human-shell/yhwh-weather` | org.ld0.yhwh-weather |
| yhwh-cloud | `new-human-shell/yhwh-cloud` | com.thedynamiclinker.yhwh.cloud |
| we-board | `new-human-shell/the-we-board` | org.weboard.ime |
| nostalgia | `notarealdeveloper/nostalgia` | org.rootenterprise.nostalgia |
| optimal | `new-human-shell/optimal` | com.thedynamiclinker.optimal |
| dos-loom | `notarealdeveloper/loom`, ios/DOS.xcodeproj, scheme DOS | org.ld0.dos |

YTDL uses the app and `org.rootenterprise.ytdl.share`. The extension saves one link in its own keychain group. The signer gives YTDL access to that group and checks the exported entitlements. Both profiles use the registered family devices. [Install YTDL](https://ld0.org/yhwh/ios/#ytdl) from Safari and use Update All for future builds.

The YTDL build uses the same pinned yt-dlp, EJS and certifi wheels as Android, CPython 3.13 from BeeWare and Apple’s JavaScriptCore. Video prefers a file with sound. Best video can combine Apple-compatible tracks in AVFoundation. MP3 uses [LAME 3.100](https://lame.sourceforge.io/) under LGPL-2.0-or-later. The archive includes the LAME notices. Its build script, source location and checksum are in `native/ytdl-ios/MP3/build.sh`. Use `bash native/ytdl-ios/build.sh` to rebuild and relink on a Mac with Xcode, Python 3.13 and an iPhone simulator. Release builds use the hosted workflow. Test fixtures use local synthetic data.

BTS House uses one app target with no extensions. The family workflow picks up `BTSHouse-unsigned.ipa` after promotion. It can sign BTS House when the existing Apple team can provision the app or when an approved fallback profile is available in `COO_PROFILE_BTS_HOUSE` and `bts-house` is listed in `COO_READY_APPS`. [The web app](https://ld0.org/bts-house/) works independently.

The journal has its own signing workflow in the private app repository.
Register `dev.rskottap.yhwhhealth.share` for RecipeShare and
`group.dev.rskottap.yhwhhealth` for both targets. Enable HealthKit on the
main app. Only the unsigned journal build belongs on the public COO page.

Helth uses its own profiles. Register `org.ld0.yhwh.helth.share` for
RecipeShare and `group.org.ld0.yhwh.helth` for both targets. Enable
HealthKit on the main app. Keep signed packages private.

The original Health app uses the HealthKit capability. Its widget target is
`org.ld0.yhwh-health.widget`. Add the group `group.org.ld0.yhwh-health` to
both Health targets and include the registered phones in both profiles.
We Board needs App IDs and profiles for both the container and its keyboard extension (`org.weboard.ime.keyboard`).
Enable the app group `group.org.weboard.ime` on both IDs. Use the same family
device list for the app and extension. Use the iOS build workflow in each app
repository for its project generation and build commands.
