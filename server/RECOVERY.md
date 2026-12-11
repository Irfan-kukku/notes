# Pairing recovery API

These routes are server-only recovery operations. They are not called by the
mobile app, and the recovery secret must never be added to app configuration,
source code, an IPA, a request body, a query string, or a URL.

## Required server environment

Set `PAIRING_RECOVERY_SECRET` only in the hosting provider's encrypted
environment variables. It must contain at least 32 random bytes (for example,
a 32-byte random value encoded as Base64). Generate and store it in a password
manager. Do not send it to anyone or commit it to this repository.

The server also requires the existing `FIREBASE_PROJECT_ID` and
`FIREBASE_SERVICE_ACCOUNT` values. Do not add production credentials to CI or
the emulator test environment.

## Two-step recovery protocol

Call both routes over HTTPS and include the same header:

```
Authorization: Bearer <PAIRING_RECOVERY_SECRET>
```

1. Send an empty-body POST to `/api/pairing/recovery/challenge`. The response
   contains a one-use challenge ID, challenge token, current config fingerprint,
   and expiry. The raw challenge token is returned once; Firestore stores only
   its SHA-256 hash.
2. Within five minutes, send a POST to
   `/api/pairing/recovery/confirm` with a JSON body containing exactly
   `challengeId`, `challengeToken`, and `configFingerprint` from step 1.

The two requests must originate from the same public IP. Vercel's
`x-real-ip` request header is used for this binding; the server stores only a
SHA-256 hash of the IP identifier. Attempts are limited to 10 per hashed IP
per 10-minute window. The endpoint returns generic authorization and rate-limit
errors and does not log request values.

Do not repeat the confirm request with an expired, consumed, or mismatched
challenge. A successful response with `claimsCleanup: "partial"` means the
backup and config reset already committed, but one or more legacy
`deviceId` custom claims still need separate attention.

## What confirmation changes

One Firestore transaction:
- rereads the challenge and `privatePair/config`;
- verifies the challenge, expiry, client binding, and config fingerprint;
- creates `privatePairBackups/{backupId}` with the complete original config
  and non-sensitive audit metadata;
- deletes only `privatePair/config`; and
- marks the challenge consumed.

Only after that transaction commits does the service remove the `deviceId`
custom claim from former members, preserving unrelated custom claims.

It does not modify conversations, pairings, Signal keys, or local message
caches. It does not delete Firebase Authentication user accounts; it only
removes the `deviceId` custom claim from former members and preserves their
unrelated custom claims. The backups,
challenge records, and rate-limit records are server-managed documents; the
Firestore client rules do not grant mobile clients access to them.

## Deployment status

Adding these files does not deploy or activate the routes. Set server secrets,
deploy, and perform any live recovery only as a separately authorized step.
All automated recovery tests use the `demo-folio-notes` Firestore and Auth
emulators.
