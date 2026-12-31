# Family iPhone and iPad releases

[COO installs](https://ld0.org/yhwh/ios/) · [Organizer setup](https://ld0.org/yhwh/ios/todo/#setup) · [Builds](https://github.com/thedynamiclinker/thedynamiclinker.com/actions/workflows/coo-family.yml)

The personal YHWH Health journal keeps its own Apple identity, profiles, invite, Worker and release pipeline. The other 12 apps use one dedicated Apple Distribution identity on the approved family team. No App Store submission is involved.

## Organizer setup

Use the account holder's team. In [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api), request API access if needed. Create a dedicated Admin team key for distribution provisioning. Team keys can affect every app on that account. Save the single download securely and never commit or upload it. The helper looks for `AuthKey_*.p8` in the working directory and Downloads and prompts locally for the Issuer ID.

On the organizer's Linux computer, use Python 3.11+, OpenSSL 3, curl, sha256sum, and gh logged into a repository administrator account. If the system Python lacks cryptography 45+, enable Python venv and pip. The command downloads a pinned revision and checks three files before running them.

```bash
curl -fsSL https://raw.githubusercontent.com/thedynamiclinker/thedynamiclinker.com/b71254a76afaa8cb551e825b6c653ded7013f6e3/tools/ios_ci/setup.sh | bash
```

By default all enabled iPhones and iPads are included. To limit devices, replace the final `bash` with `bash -s -- --udid FIRST --udid SECOND`. A prior explicit selection is remembered. Add `--key /path/to/AuthKey_XXXXXXXXXX.p8` to select a file directly. The helper also runs from a reviewed checkout as `python3 tools/ios_ci/provision.py`.

The helper calls Apple to prepare the separate certificate and app profiles. It never revokes a certificate. If Apple has no free distribution certificate slot, stop to review the certificates with the account holder. Keep a private backup of the original P8 and `~/.config/ld0-coo`. The latter contains the unencrypted distribution key, password and family invite, protected by local directory and file permissions. The P8 itself stays at its original location. This machine reuses the configuration on later runs.

For retries, copy the current command above onto the original computer. Earlier commands pin earlier versions. If a verified profile lacks an App Group, find or register the group and assign it to both target identifiers in Apple Developer. Enable HealthKit on the main Health targets if prompted. Rerun the command for pending apps, device changes or profile renewal. The Admin API key is never available to CI, so Apple-side renewals require the local computer.

### Repair a partial install list

Use [extension repair](https://ld0.org/yhwh/ios/todo/#extensions) on the original computer. It runs the pinned command above with `bash -s -- --repair-extensions`. Check the reported IDs in Apple Developer. Enabling App Groups and assigning a specific group are separate steps. Save the group on both identifiers. Check HealthKit on each main Health app.

If a verified profile still lacks a capability, the command waits while you fix the assignments. Type `yes` after saving. The client reuses any now-valid profiles and only requests a replacement for a target still missing a required capability. It checks both targets before uploading, keeps the existing family invite, and stops before publishing if a previously ready app no longer verifies. Keep using the ordinary command to change the device list or renew expiring profiles.

## Publishing

The helper configures the master-only `coo-ios` GitHub environment and stores the distribution P12, password, invite and compressed profiles as environment secrets. It starts the COO family iOS workflow on master. Keep write access to the repository restricted to trusted maintainers. The repository variable `COO_FAMILY_ENABLED` gates signing and scheduled checks. Set it to `false` to pause them. New profiles are selected by the environment variable `COO_READY_APPS`.

Six signed outputs start from the hub's unsigned device archives and six from the apps' GitHub Actions release assets. Verify the build provenance in each upstream project. The workflow checks asset digests, bundle IDs, device platform and extensions. A hosted Mac signs embedded libraries and app extensions first, exports using Xcode Release Testing, then verifies each profile, the distribution identity, entitlements, device coverage and expiry. A forced run exports fresh builds. Pushes to the monitored paths and daily checks pick up changed inputs once enabled.

The upload Worker uses the existing FAMILY_IOS R2 binding. Short-lived GitHub OIDC tokens bind each upload to its exact key, contents, prior state, release workflow, branch and environment. The Worker does not provide list or download access. A test identity can only write an empty test catalog, verify delivery through ld0.org and remove that test. Publishing compares the manifest and IPA bytes on ld0.org, including a byte-range request, then updates the catalog conditionally. A failed app leaves the previous entry in place. Do not put a signed IPA, device ID or invite in a public artifact, Git or logs.

The organizer's terminal prints the private family link. Open it once in Safari on each registered device. Tap Install for each app or update. Anyone with the link can download the IPAs and see the device IDs inside. Only covered devices can install. Verify launch on an actual device.

## Target inventory

| App key | Xcode project or source | Bundle ID |
| --- | --- | --- |
| tabulate | Hub `native/tabulate/ios` and `site/yhwh/ios/tabulate` | org.ld0.tabulate |
| touchris-2 | Hub: `site/yhwh/ios/TouchRis2-Xcode.zip`, scheme TouchRis2 | org.ld0.lanternduel |
| ancestral | `new-human-shell/ancestral`, ios/Ancestral.xcodeproj, scheme Ancestral | org.rootenterprise.ancestral |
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
