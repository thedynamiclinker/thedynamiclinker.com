# Family iPhone releases

The COO page at `https://ld0.org/yhwh/ios/` reads a private release list.
Use an active LD Apple Developer team and the registered family iPhones.

| App key | Xcode project or source | Bundle ID |
| --- | --- | --- |
| touchris-2 | Hub: `site/yhwh/ios/TouchRis2-Xcode.zip`, scheme TouchRis2 | org.ld0.lanternduel |
| ancestral | `new-human-shell/ancestral`, ios/Ancestral.xcodeproj, scheme Ancestral | org.rootenterprise.ancestral |
| yhwh-mobile | `new-human-shell/yhwh-mobile` | org.rootenterprise.yhwhmobile |
| yhwh-health | `new-human-shell/yhwh-health` | org.ld0.yhwh-health |
| yhwh-weather | `new-human-shell/yhwh-weather` | org.ld0.yhwh-weather |
| yhwh-cloud | `new-human-shell/yhwh-cloud` | com.thedynamiclinker.yhwh.cloud |
| we-board | `new-human-shell/the-we-board` | org.weboard.ime |
| nostalgia | `notarealdeveloper/nostalgia` | org.rootenterprise.nostalgia |
| optimal | `new-human-shell/optimal` | com.thedynamiclinker.optimal |
| dos-loom | `notarealdeveloper/loom`, ios/DOS.xcodeproj, scheme DOS | org.ld0.dos |

Health uses the HealthKit capability. Its widget target is
`org.ld0.yhwh-health.widget`. Add the group `group.org.ld0.yhwh-health` to
both Health targets and include the registered phones in both profiles.
We Board needs App IDs and profiles for both the container and its keyboard extension (`org.weboard.ime.keyboard`).
Enable the app group `group.org.weboard.ime` on both IDs. Use the same family
device list for the app and extension. Use the iOS build workflow in each app
repository for its project generation and build commands.

1. Use the current project for each app. Register its App ID if needed.
   Use an Apple Distribution identity and an ad hoc provisioning profile
   for that ID. Include all intended devices. Keep credentials in the CI
   secret store. Archive on hosted macOS for generic iOS devices and export
   with Xcode's Release Testing (ad hoc) method. For DOS, use the project's
   runtime build steps and the family's authorized game files. If an app's
   device build fails, publish the other ready apps independently.
2. Use the private R2 bucket bound to the hub Worker as `FAMILY_IOS`.
   Reuse the family's existing invite. For the first release generate one
   with `secrets.token_hex(16)` in Python and store it as a CI secret.
   The invite grants read access to all packages in its directory. Keep it
   and the signed IPAs out of public Git, public artifacts and CI logs.
3. For each signed IPA, choose a fresh build directory, for example
   `42-r2`. Set `key=<invite>/<app key>/<build>`. The IPA's HTTPS address
   is `https://ld0.org/yhwh/ios/family/<key>/app.ipa`. On the signing Mac
   pipe that address into the validator with shell tracing off:

       python3 tools/ios-family-manifest.py APP SIGNED.ipa - > manifest.plist

   The command reads the address from standard input. On success upload
   the signed file and generated manifest as `<key>/app.ipa` and
   `<key>/manifest.plist`, respectively. For example, use the R2 S3 API or
   `wrangler r2 object put BUCKET/KEY --file FILE --remote` with masked
   paths. Use a new build directory each time phones or profiles change.
4. Verify the two live objects on ld0.org first. Parse the manifest and
   check its bundle ID, build, and package URL. Check the downloaded IPA
   against the signed local file. Then read and update
   `<invite>/releases.json` in the same bucket. Preserve the other apps.
   Serialize publishes for that invite or use a conditional object write.
   The `expires` value is the earliest expiration across all profiles and signing
   certificates in the IPA, in UTC. Each catalog entry looks like:

       {"apps":{"ancestral":{"build":"42-r2","expires":"2027-12-01T00:00:00Z"}}}

5. Return the private `https://ld0.org/yhwh/ios/#family=<invite>` link to
   the owner. Each tester opens it once in Safari. For each ready app,
   check the Install button and confirm installation and launch on a
   registered iPhone. If iOS requests Developer Mode, follow its prompt
   under Settings > Privacy & Security, restart, and confirm. Refresh the
   profiles and redistribute before expiration or after adding a phone.

## Hosted builds

[Family iPhone builds](../.github/workflows/ios-family.yml) uses one disposable
macOS runner per app. Its default run only checks device archives and bundle IDs.
No job publishes an Actions artifact. A failed app leaves the other jobs running.

1. Check the pinned source revisions and generation commands in
   [family_targets.py](family_targets.py) against the current iOS projects.
   The `all` selection reports and skips projects without a verified revision.
   Nostalgia and DOS/Loom still need their source workflows. For DOS, confirm
   which runtime and game files the family can use before adding a build step.
2. Confirm the LD team, enabled iPhones, HealthKit, and the two app groups
   described above. Each release includes every enabled iPhone on that team.
   Optionally set the Actions variable `FAMILY_PHONE_COUNT` to reject an
   unexpected count. Review the actual device list in the Apple portal.
3. Reuse the protected release credentials. Map existing secret names to the
   workflow inputs below if necessary. Keep the values out of the repository,
   build logs, screenshots, and support messages.
4. Once the workflow is on `master`, go to **Actions → Family iPhone builds →
   Run workflow**. Choose one app key or `all`. Enable private publishing only
   for the reviewed revision on `master`. This can register missing ordinary
   App IDs and create profiles. It never revokes a certificate or a profile.
   Health and We Board require their capabilities on the team first.
5. Check each job. The publisher verifies the manifest and package bytes before
   updating the catalog. An error after a catalog write may mean the new entry
   is already active. Inspect it before retrying. A verified link still needs a
   launch test on the registered phones.

| Purpose | Actions secret names |
| --- | --- |
| Team and App Store Connect provisioning key | `APPLE_TEAM_ID`, `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_KEY_P8_BASE64` |
| Existing Apple Distribution identity | `IOS_DISTRIBUTION_P12_BASE64`, `IOS_DISTRIBUTION_P12_PASSWORD` |
| Existing Cloudflare deployment and private storage | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| Optional bucket name check and separate R2 credentials | `FAMILY_R2_BUCKET`, `FAMILY_R2_ACCESS_KEY_ID`, `FAMILY_R2_SECRET_ACCESS_KEY` |
| Existing private invitation | `FAMILY_INVITE` |

The storage check reads the deployed Worker’s `FAMILY_IOS` binding and
checks that neither a managed nor a custom domain exposes the bucket.
It never reads an object or tests writes. The publisher checks again before
uploading and uses Cloudflare's [documented token mapping](https://developers.cloudflare.com/r2/api/tokens/)
if the two scoped keys are absent. The deployment token must have permission
to inspect those settings. Object writes need separate R2 authorization on
the selected credential. Avoid broadening the deployment token if a
bucket-scoped key pair is available.

Use the owner’s private copy of the invitation for delivery. CI does not print
the link. Keep public bucket access disabled.
