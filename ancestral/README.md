# Ancestral sign-in

Save a human’s email, phone number or both in Contacts, Family or Invite. Saving a contact doesn't send a download link.
On any new device, enter either saved address, open the link once and
return to the requesting device.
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

Public game characters can carry their stable cast slug in `profile.castId`.
The slug helps contacts on other devices match a player to the cast. It has
no effect on permission checks. Keep local phonebook identifiers private.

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

Version 4 also gives the requesting device an eight-digit reference for 15 minutes.
If delivery fails, open **Use signed-in browser** or send the request link
to your other device with Mail or Messages. An existing verified session
for the same character can approve the matching request. Opening a link,
knowing a reference or sending a draft never grants access on its own.

On a signed-in device, **Invite → Help sign in** accepts the same reference.
An inviter who manages all the matching characters can open a draft to the
saved address. The recipient must open the new verification link to finish.
A shared address never gives one character permission to approve another.
Changing a sign-in address, cancelling or revoking invalidates pending links.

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
