# Mobile releases

Push the change to the app’s default branch. Hosted builds and Cloudflare handle publishing. For a finished build, either maintainer can open [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml) from a phone or laptop, choose **Run workflow** on **master**, and select the app. Open the links in the run summary to see what published. A green queue only means the publishers started. Shared publishers also pick up other ready builds in their group. Use **Family iOS** to retry signing after an import. The separate journal uses **master** in its own repository. No personal machine needs to stay online.

| Task | Hosted control | Check |
| --- | --- | --- |
| Update Ancestral | [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml) → Ancestral | Check the [public walk](https://ancestral.run/), [family entrance](https://ld0.org/ancestral/), Android checkpoint and private install |
| Update ABC House | [Standalone Android build](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/abc-house-apk.yml) · [Release instructions](../native/abc-house/README.md) | [ABC House APK](https://ld0.org/yhwh/android/abc-house.apk) and [CEO](https://ld0.org/yhwh/android/mobile/#abc-house) |
| Update BTS House | [Android release](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/bts-house-apk.yml) · [iOS build](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/bts-house-ios.yml) | [CEO](https://ld0.org/yhwh/android/mobile/#bts-house) and [COO](https://ld0.org/yhwh/ios/#bts-house) |
| Update Wobot | [Mobile builds](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/wobot.yml) · Clear **Build without signing or publishing** to release | [Phone APK](https://ld0.org/yhwh/android/wobot.apk), [Wear OS APK](https://ld0.org/yhwh/android/wobot-wear.apk) and [COO](https://ld0.org/yhwh/ios/#wobot) |
| Sign the 14 family apps | [COO family iOS](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml) | [COO](https://ld0.org/yhwh/ios/) → Check again |
| Publish updated public APKs | [Public releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/public-android.yml) | [CEO downloads](https://ld0.org/yhwh/android/mobile/) |
| Collect private app builds | [Private releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/private-android.yml) | Check the Android and iOS import jobs |
| Refresh Update All | [Android catalog](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/android-suite-index.yml) | Check both mirrors and the published hashes |
| Refresh the separate journal | [Journal builds](https://github.com/new-human-shell/yhwh-health/actions) | Run iOS with optional modes off. A verified manual installer queues the journal deployment. |
| Check journal billing | [Stripe sandbox](https://github.com/new-human-shell/yhwh-health/actions/workflows/stripe-sandbox.yml) | Check only tests pricing and webhook handling without a payment |
| Republish the website | [Hub deployment](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/publish-hub.yml) | Check the published revision on both domains |
| Check older Adam and Files downloads | [Standalone Android](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/standalone-android.yml) | **Check** builds both without publishing. For a version bump, select the app in **Update apps**. |
| Check the LD0 forwarding Worker | [LD0 alias](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/ld0-alias.yml) | Leave Publish unchecked to verify access and routing. Website releases already reach both domains. |

### Adding an Android phone app

Append a record to `.github/android-suite/baseline.json` in release order. Include the package, APK filename, signer fingerprint, first build code and SHA-256, plus a short `label` for the updater. Add the matching CEO download with a release placeholder and publish the signed APK on both hosts. Keep the original eight entries in place. The publisher reads Android version and processor requirements from each verified APK. Run `python3 -m unittest discover -s .github/android-suite` and confirm both feeds and the CEO page agree.

Cloud 2.6.9 and Mobile 1.12.5 discover additions from the release feed. On first sight of an unfamiliar package they check its identity against the public hub registry on master and retain its signer for later checks. A new phone app no longer requires a new updater build. Keep Wear OS companions separate.

Adam and Files are separate from the phone catalog. The standalone job builds the selected master revision and checks its version code and package against the existing APK. It uses `adam-signing` or `files-signing` in the same private Cloudflare KV namespace as the preview signer. Reuse the original PKCS12 and password in the existing signing record format. A missing download or key, a different certificate or an outdated version stops publication. The old `yhwh-android.apk` path returned Files during the migration. Keep the general download page linked to the catalog’s `yhwh-mobile.apk`. Restore the original Adam route and check the signing record before retrying Adam. The catalog and YHWH Mobile remain independent.

Keep private signing identities in the existing Cloudflare storage or the app’s hosted signing environment. Preserve the current signer, bundle and package IDs, invite and data when updating. For Apple provider access and App Group assignments see [family signing](ios-family.md).

Stripe keys and webhook secrets stay on their respective Cloudflare Workers. Changing app code does not require retrieving them. The test Worker is separate from production. A successful check alone does not publish. For test deployment access see the journal’s [billing notes](https://github.com/new-human-shell/yhwh-health/blob/master/server/BILLING.md). Keep real payments and the free pilot settings unchanged during release checks.
