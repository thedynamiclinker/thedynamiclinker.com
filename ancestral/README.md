# Ancestral sign-in

Save a human’s email, phone number or both in Contacts, Family or Invite. Saving a contact doesn't send a download link.
On a new device enter either saved address. Choose **Show a code** for direct approval or **Send me a link** for text or email.
US mobile numbers accept ten digits. Include a country code outside the US.

Jason's original pinned installation stays linked. The hub reserves two
organizer addresses by digest. Each address requires proof before another
installation can act as Jason. A name, a role, an address, a device ID or
a backup alone cannot grant access. To change a reserved destination, set
`ANCESTRAL_OWNER_EMAIL` or `ANCESTRAL_OWNER_PHONE` on the Worker. Review
and disconnect older organizer devices when rotating those contacts.
Keep personal addresses and credentials out of source and app builds.

## Sharing an address

An organizer can save the same phone or email for multiple characters.
A player can share the address verified on their own device with a new
character they invite. The app sends `shareContact: true` on these saves.
Older clients still get a conflict for accidental duplicate assignments.

A shared sign-in starts in the usual way. When the link opens, the
link holder chooses the character for the requesting installation. Choosing
Luna grants only Luna’s play access. The request itself never lists the
choices. Each link is bound to its original assignments and expires if one of
those grants changes or disappears. Existing single-character links still
finish in one tap.

When approving a request by number, the helper chooses between their own
character and the characters they can manage. Approval for Luna never grants
organizer rights. Switching from a failed email request to the number keeps
the same request open on both devices. An organizer signed in on a second
device can also open Invite and choose a character sharing the address used
on that device. This replaces the device’s organizer access in one write.
The original pinned installation stays linked.

## Come 来

An inviter opens Come and chooses an existing player or names a new guest.
The QR link and eight digits locate the same 15-minute invitation. A guest
can open the link in a browser, or paste it or enter the number in **Join
with Come** in the installed app. The two devices show the same two words.
Compare them before approving on the inviting device. The server checks
the exact responding device and creates a new character only on approval.
Changing a saved assignment cancels outstanding invitations for it.

The **Test Come and Invite on the published client** workflow exercises the
app revision in the release marker with a local copy of this service and
simulated delivery. **Verify Ancestral Worker access** checks secret rotation
on a temporary Worker that has no routes or production data.

Public game characters can carry their stable cast slug in `profile.castId`.
The slug helps contacts on other devices match a player to the cast. It
grants no account permissions. The Wilmington house recognizes Susie and
Mark by matching the signed-in player to the household adult's saved cast
assignment. Keep local phonebook identifiers private.

## Delivery

The original organizer Android installation requests SMS access once.
Stop or restart the sender under **Invite → My account**. One organizer
device at a time holds a long poll. Only the service can choose an assigned
destination. The SIM sends a fixed sign-in message. The verification proof
is never in a public URL path, account listing, saved draft or durable queue.
The sender must be online with SMS service. A configured Twilio sender
takes priority and removes this device dependency.

Cloudflare Email Sending uses the Worker binding restricted to
`signin@ancestral.run`. Use **Set up Ancestral sign-in email** on master
to enroll the domain. It uses the deployment token for zone lookup and
can use a separate `CLOUDFLARE_EMAIL_API_TOKEN` Actions secret with
Account → Email Sending → Edit. Alternatively, onboard `ancestral.run`
once under Cloudflare Email Service → Email Sending. The binding works
without another deployment. Workers Free is limited to verified destinations.
Existing Resend settings take priority.

Optional Worker secrets for dedicated senders follow.

| Channel | Settings |
| --- | --- |
| Email | `RESEND_API_KEY` and `ANCESTRAL_EMAIL_FROM` on a verified sending domain |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `ANCESTRAL_SMS_FROM` |

`GET /ancestral/verify/delivery.json` reports configured routes. It doesn’t check
the phone’s availability or test email acceptance. An organizer sees sender
state in `identity-list`. When a provider rejects a message, the service invalidates its proof.

### Use a signed-in device

**Show a code** starts a 15-minute request with `identity-pair`. It never
contacts an SMS or email provider. On a signed-in device, open **Invite →
Help sign in**, tap the matching request or enter the eight digits, check
the numbers, and approve the named player. The new device joins automatically.

The service rechecks the helper, destination, device and assignment on
approval. The player can transfer their own account. The organizer or an
inviter managing the entire destination can approve one matching player
using a request-specific choice. A paired device does not prove ownership
of a shared phone or mailbox. A number by itself cannot authorize anything.

**Send me a link** requests automatic delivery. The recipient taps the link
to sign in. If delivery fails, the same request can be approved directly
or the inviter can send a fresh link through Messages or Mail. A draft
does not count as delivery. Changing a sign-in address, cancelling or
revoking invalidates pending requests.

The contact list and saves return a revision. Queued edits include
`ifContactRevision` to prevent an offline update from silently restoring
revoked access or overwriting newer contact details.

## Access and revocation

Each sign-in link expires after 15 minutes. A visible verification page
clears the fragment and signs in only the requesting installation. Each
device keeps a private credential outside game saves. There’s no periodic
renewal. The organizer can disconnect a single device in **My account →
Devices**. The original organizer pin remains a recovery option.

Any admitted player can invite another character. The assigning player and
organizer can edit or revoke an assignment. Removing a sign-in method
disconnects sessions verified through it. Revoking a character removes
all that character’s installations.

Unknown contacts return 404. Requests are limited by source and address.
Version 3 supports returning to the native app without putting a credential
in the return URL. A stale status check returns 410.

Run `node --test tests/identity.mjs tests/signin-texts.mjs tests/ancestral-invitations.mjs`
with Node 24. The tests never send real messages.
