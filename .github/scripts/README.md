## Android previews

Push to `master` in `new-human-shell/the-we-board` or `new-human-shell/yhwh-cloud`.
The app workflow tests and uploads an unsigned Android preview. The hub checks
for successful builds of the current heads every ten minutes. To publish sooner,
run **Publish Android previews** from the hub’s Actions tab after the app build
finishes. GitHub may defer scheduled runs or disable them after 60 days of
inactivity in the hub. Re-enable the workflow from Actions if needed.

Each preview has its own application ID and signing certificate. Keep the
**LD Android Preview Signing** KV namespace private, with no bindings to public
Workers. It holds the persistent signing records and last verified versions.
Keep it when switching Cloudflare accounts or changing the publisher. The publisher
reads the version code from the built APK and checks it against the previous
signed download. Revert source and push a fresh build for a rollback.

Publish only through the existing two APK Workers. Keep the hidden page and
the independent YHWH Mobile deployment unchanged.
