#ifndef WOBOT_FAMILY_TRANSPORT_H
#define WOBOT_FAMILY_TRANSPORT_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

typedef struct RRDevice RRDevice;

// Both calls are blocking. Run on FlightDriver's serial worker, keeping its
// verified local link and cancellation flag alive for the entire call.
// Returns a JSON dictionary keyed by installed family ID, with "version" and
// "build" strings. NULL means the lookup failed. Release with rr_string_free.
char *family_inventory(RRDevice *device);

// Pass a private, local file path, exact CFBundleVersion strings and the
// signed IPA's SHA-256 from the authenticated catalog. All strings are UTF-8.
// 0 verified on device, 1 bad request, 2 invalid package, 3 stale inventory,
// 4 transport failure, 5 iOS refused, 6 timeout/unconfirmed, 7 cancelled.
// An upgrade already accepted by iOS cannot be cancelled. Requery the device
// after an interruption. Upgrade Wobot itself last, since iOS can close it.
int32_t family_upgrade(RRDevice *device, const char *path, const char *bundle,
                       const char *installed_build, const char *target_build,
                       const char *sha256);

#ifdef __cplusplus
}
#endif
#endif
