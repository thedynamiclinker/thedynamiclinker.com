# Family iPhone releases

The COO page at `https://ld0.org/yhwh/ios/` reads a private release list.
Use an active LD Apple Developer team and the registered family iPhones.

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
