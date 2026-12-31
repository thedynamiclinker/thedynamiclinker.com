# Mobile releases

Push the change to the app’s default branch. Hosted builds and Cloudflare handle publishing. For a finished build, either maintainer can open [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml) from a phone or laptop, choose **Run workflow** on **master**, and select the app. Open the links in the run summary to see what published. A green queue only means the publishers started. Shared publishers also pick up other ready builds in their group. Use **Family iOS** to retry signing after an import. The separate journal uses **master** in its own repository. No personal machine needs to stay online.

| Task | Hosted control | Check |
| --- | --- | --- |
| Update Ancestral | [Update apps](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/update-apps.yml) → Ancestral | Check the [public walk](https://ancestral.run/), [family entrance](https://ld0.org/ancestral/), Android checkpoint and private install |
| Sign the 12 family apps | [COO family iOS](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml) | [COO](https://ld0.org/yhwh/ios/) → Check again |
| Publish updated public APKs | [Public releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/public-android.yml) | [CEO downloads](https://ld0.org/yhwh/android/mobile/) |
| Collect private app builds | [Private releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/private-android.yml) | Check the Android and iOS import jobs |
| Refresh Update All | [Android catalog](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/android-suite-index.yml) | Check both mirrors and the published hashes |
| Refresh the separate journal | [Journal builds](https://github.com/new-human-shell/yhwh-health/actions) | Run iOS with optional modes off. A verified manual installer queues the journal deployment. |
| Check journal billing | [Stripe sandbox](https://github.com/new-human-shell/yhwh-health/actions/workflows/stripe-sandbox.yml) | Check only tests pricing and webhook handling without a payment |
| Republish the website | [Hub deployment](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/publish-hub.yml) | Check the published revision on both domains |
| Check older Adam and Files downloads | [Standalone Android](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/standalone-android.yml) | **Check** builds both without publishing. For a version bump, select the app in **Update apps**. |
| Check the LD0 forwarding Worker | [LD0 alias](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/ld0-alias.yml) | Leave Publish unchecked to verify access and routing. Website releases already reach both domains. |

Adam and Files are separate from the 15-app catalog. The standalone job builds the selected master revision and checks its version code and package against the existing APK. It uses `adam-signing` or `files-signing` in the same private Cloudflare KV namespace as the preview signer. Reuse the original PKCS12 and password in the existing signing record format. A missing download or key, a different certificate or an outdated version stops publication. The old `yhwh-android.apk` path returned Files during the migration. Keep the general download page linked to the catalog’s `yhwh-mobile.apk`. Restore the original Adam route and check the signing record before retrying Adam. The catalog and YHWH Mobile remain independent.

Keep private signing identities in the existing Cloudflare storage or the app’s hosted signing environment. Preserve the current signer, bundle and package IDs, invite and data when updating. For Apple provider access and App Group assignments see [family signing](ios-family.md).

Stripe keys and webhook secrets stay on their respective Cloudflare Workers. Changing app code does not require retrieving them. The test Worker is separate from production. A successful check alone does not publish. For test deployment access see the journal’s [billing notes](https://github.com/new-human-shell/yhwh-health/blob/master/server/BILLING.md). Keep real payments and the free pilot settings unchanged during release checks.
