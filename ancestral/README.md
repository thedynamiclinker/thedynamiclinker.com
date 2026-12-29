# Ancestral sign-in

The organizer device starts the invitation tree. Any admitted player can assign
an email, a mobile number in international format, or both to a character.
The organizer or the assigning player can edit or revoke the assignment.
New players receive character access only.

For automatic delivery, set the following on the hub Worker. Use Worker secrets
for the API credentials. Keep them out of the repository and app builds.

| Channel | Settings |
| --- | --- |
| Email | `RESEND_API_KEY` and `ANCESTRAL_EMAIL_FROM` on a verified sending domain |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and a messaging-enabled `ANCESTRAL_SMS_FROM` |

Without a configured sender, or when the provider rejects a send, the assigning
player delivers the verification message from **Invite → Sign-in requests**.
This mode trusts that player to send the addressed draft unchanged and leave
confirmation to the recipient. Configure both senders for hands-off delivery.

A request expires after 15 minutes. Opening the verification page clears its
fragment and never signs anyone in. Tapping **Confirm sign-in** authorizes only
the installation that made the request. The installation retains its private
credential outside the game save. The service stores a digest of this credential
and checks the assignment on reconnect. Sign-out disconnects that installation.
Removing a contact disconnects devices verified through that contact, and removing
access disconnects all devices for that character.

Run `node --test tests/identity.mjs tests/ancestral-invitations.mjs` with Node 24.
The tests simulate both providers and never send real messages.
