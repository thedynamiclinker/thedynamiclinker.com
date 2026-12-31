# Mobile releases

Push the change to the app’s default branch. Hosted builds and Cloudflare handle publishing. Both maintainers can use the hub’s GitHub Actions from a phone. To retry, open a workflow and choose **Run workflow** on **master**. Use **main** for the separate journal. No personal machine needs to stay online.

| Task | Hosted control | Check |
| --- | --- | --- |
| Sign the 12 family apps | [COO family iOS](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml) | [COO](https://ld0.org/yhwh/ios/) → Check again |
| Publish updated public APKs | [Public releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/public-android.yml) | [CEO downloads](https://ld0.org/yhwh/android/mobile/) |
| Collect private app builds | [Private releases](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/private-android.yml) | Check the Android and iOS import jobs |
| Refresh Update All | [Android catalog](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/android-suite-index.yml) | Check both mirrors and the published hashes |
| Refresh the separate journal | [Journal builds](https://github.com/new-human-shell/yhwh-health/actions) | Run iOS with optional modes off, then Deploy YHWH Health |
| Check journal billing | [Stripe sandbox](https://github.com/new-human-shell/yhwh-health/actions/workflows/stripe-sandbox.yml) | Check only tests pricing and webhook handling without a payment |
| Republish the website | [Hub deployment](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/publish-hub.yml) | Check the published revision on both domains |

Keep private signing identities in the existing Cloudflare storage or the app’s hosted signing environment. Preserve the current signer, bundle and package IDs, invite and data when updating. For Apple provider access and App Group assignments see [family signing](ios-family.md).

Stripe keys and webhook secrets stay on their respective Cloudflare Workers. Changing app code does not require retrieving them. The test Worker is separate from production. A successful check alone does not publish. For test deployment access see the journal’s [billing notes](https://github.com/new-human-shell/yhwh-health/blob/main/server/BILLING.md). Keep real payments and the free pilot settings unchanged during release checks.
