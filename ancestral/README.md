# Ancestral sign-in

Open **Phone → Invite**, find or create a character, and save their email,
phone number, or both. Saving a contact doesn't send a download link.
On any new device, enter either saved address, open its verification link,
tap **Confirm sign-in** and return to the device that requested access.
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

A shared sign-in starts in the usual way. After **Confirm sign-in**, the
link holder chooses the character for the requesting installation. Choosing
Luna grants only Luna’s play access. The request itself never lists the
choices. Each link is bound to its original assignments and expires if one of
those grants changes or disappears. Existing single-character links still
finish in one tap. Only an organizer can relay a shared verification draft.
When Luna is a choice, the draft appears once on her card.

Public game characters can carry their stable cast slug in `profile.castId`.
The slug helps contacts on other devices match a player to the cast. It has
no effect on permission checks. Keep local phonebook identifiers private.

## Delivery

Configure the following Worker secrets for automatic delivery.

| Channel | Settings |
| --- | --- |
| Email | `RESEND_API_KEY` and `ANCESTRAL_EMAIL_FROM` on a verified sending domain |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and a messaging-enabled `ANCESTRAL_SMS_FROM` |

`GET /ancestral/verify/delivery.json` reports whether each sender is configured.
It never sends a message and cannot verify provider acceptance or final delivery.

If a sender is absent or rejects a send, the assigning player can send the
addressed verification message from **Invite → Sign-in requests**. For Jason,
only an existing organizer device can do this. This mode trusts the sender to
deliver the draft unchanged and leave confirmation to the recipient. If the
organizer loses every trusted device, a working sender is required for recovery.

## Access and revocation

A verification link expires after 15 minutes. Opening the page clears the
fragment. Only tapping **Confirm sign-in** authorizes the installation that
requested the link. Each device keeps a private credential outside game saves.
The Worker stores its digest and checks the assignment on reconnect. No
scheduled renewal is required. Signing out removes the current installation.
The organizer can disconnect other verified organizer devices individually.
The original deployment pin can only be changed in the Worker configuration.

Any admitted player can invite another character. New players receive play
access. The assigning player and organizer can edit or revoke an assignment.
Removing a contact disconnects sessions verified through that contact.
Revoking a character disconnects all its installations.

The version 2 request returns 404 for an unlisted address and 410 on a stale
status check. This deliberately discloses whether a contact is invited.
The Worker limits attempts by source and address and does not return player
information on a pending request. Earlier clients retain their waiting response.

Run `node --test tests/identity.mjs tests/ancestral-invitations.mjs` with Node 24.
The tests simulate the providers and never send real messages.
