# Room-Preserving Pairing Recovery Specification (v2)

**Status:** Design specification only. Not implemented or approved for production use.  
**Target branch:** `fix/safe-pairing-recovery`

## 1. Non-negotiable invariants

1. Recovery must preserve the existing `roomId`; it must never create a replacement `pair_<NEW_CODE>` room.
2. `privatePair/config` must remain present. Recovery must update it in place, not delete it.
3. The Firestore transaction must update `privatePair/config` and the existing `conversations/{roomId}` document together.
4. The two documents must contain exactly matching `members` / `participants` arrays, including the same element order, because Firestore rules use exact array equality.
5. Do not read, rewrite, delete, or migrate message subcollections, attachments, `snapEvents`, pairings, local message cache, VaultStorage, the vault master key, or Signal Keychain data as part of server recovery.
6. Never delete Firebase Auth users as part of recovery.
7. No production activation, deployment, or live recovery until implementation, emulator tests, security review, and explicit release approval are complete.

## 2. Supported recovery modes

### 2.1 Single-device replacement

The normal recovery case is one surviving device and one replaced device.

- The surviving member keeps the same Firebase UID, device ID, local vault master key, Signal keys, and local message cache.
- Replace only the lost member's UID/device binding.
- Preserve the existing room ID and the surviving member's position in the ordered member list.
- The surviving client must not clear its cache, vault, or Signal store.

### 2.2 Both-device replacement — disabled in v1

V1 must reject every request that attempts to replace both slots or replace the surviving device's own slot. Recovery when both devices are lost is not supported. It remains disabled until a separate offline recovery-key design is specified, independently reviewed, and covered by its own tests.

A freshly installed device has newly generated local vault and Signal keys. It can establish a new Signal session and decrypt messages exchanged after re-keying, but it cannot decrypt historical Double Ratchet ciphertext merely because it can access the old Firestore room. Historical recovery requires an independent encrypted export/backup or a separately designed end-to-end encrypted history transfer.

## 3. Authorization and challenge protocol

The server endpoint must use HTTPS POST only. Reject non-HTTPS requests, query-string parameters, missing/bad authorization, malformed bodies, and unsupported actions with generic errors.

- The server-only `PAIRING_RECOVERY_SECRET` must contain at least 32 bytes. Compare its hash using SHA-256 and constant-time comparison. Never expose or log it.
- Rate-limit by a SHA-256 hash of the client IP in `privatePairRecoveryRateLimits/{ipHash}`; never persist raw IP addresses.
- Issue a cryptographically random 32-byte, single-use challenge with a maximum five-minute lifetime. Persist only its SHA-256 token hash.
- Bind the challenge to the client-IP hash and a deterministic fingerprint covering both `privatePair/config` and `conversations/{roomId}`.
- Re-read and revalidate all challenge and document state in the confirmation transaction.

### V1 ownership proof — mandatory

**The operator secret and an IP-bound challenge are not proof that the caller owns the pair.** V1 requires both:

1. The operator secret `PAIRING_RECOVERY_SECRET`, sent only over HTTPS and compared using the existing SHA-256/timing-safe validation.
2. A live Firebase ID token verified by Firebase Admin. The verified token UID must be one of the two current `privatePair/config.members`, and its `deviceId` claim must exactly equal `privatePair/config.devices[uid]`. This authenticated member is the surviving device and approves replacement of the other slot.

The surviving-device token must be verified for both challenge issuance and confirmation. The confirmation transaction must re-check the current config and ensure the authenticated survivor is not the slot being replaced. V1 accepts exactly one replacement slot. Reject attempts to replace both slots, replace the surviving slot, use a non-member UID, use a mismatched `deviceId` claim, or set the replacement UID equal to the surviving UID.

Do not accept caller-supplied `replacedUid`, `newUid`, or `newDeviceId` as sufficient authorization by themselves. Both-device-lost recovery remains disabled until a separate offline recovery-key design is specified and reviewed.

## 4. Atomic Firestore confirmation

Within one Firestore transaction:

1. Read the challenge document, `privatePair/config`, and `conversations/{roomId}`.
2. Reject missing documents, consumed/expired challenges, mismatched IP hashes, invalid token hashes, or changed combined fingerprints.
3. Validate that the room ID in config resolves to the existing conversation document.
4. Validate the replacement slot is one of the two current members; the new UID is distinct from the other member; and the new device ID matches the approved 40–64 character Base64URL format.
5. Validate the ownership proof described in section 3 before any writes.
6. Create a complete backup at `privatePairBackups/{backupId}` containing:
   - Full `privatePair/config` snapshot.
   - Existing conversation's top-level metadata snapshot, including `participants` and `authorizedDevices` (not message subcollections).
   - `roomId`, source document paths, original member UIDs, backup timestamp, reason, and combined fingerprint.
7. Update `privatePair/config` in place:
   - Replace only the approved member slot and its device-map entry.
   - Preserve the existing `roomId`, `createdAt`, member ordering, and unrelated config fields.
   - Add a recovery timestamp and backup reference.
8. Update `conversations/{roomId}` in the same transaction:
   - Set `participants` to the exact same ordered two-UID array as config.members.
   - Update `authorizedDevices` for the replacement UID/device binding while preserving the surviving member's authorization and unrelated room metadata.
9. Mark the challenge consumed and associate it with the backup ID.

Do not modify `conversations/{roomId}/messages`, attachments, `snapEvents`, pairings, or Firebase Auth user records.

## 5. Custom-claim reconciliation after commit

Only after the Firestore transaction commits:

- Set `deviceId: newDeviceId` on each newly bound UID, preserving every unrelated custom claim.
- Remove only `deviceId` from each replaced/stale UID, preserving every unrelated custom claim.
- Never attempt to roll back the committed Firestore membership update because an Auth claim write failed.

Persist enough non-secret reconciliation state with the backup to make retries idempotent and auditable. A partial result must report `firestoreUpdated: true`, `claimsReconciled: false`, the backup ID, and a failed-claim count. A retry must reconcile claims only; it must not apply the membership transaction a second time.

The pairing create/join flows must capture the previous `deviceId` claim before setting a new one and restore/remove only that claim if the subsequent Firestore transaction fails. Unrelated custom claims must survive rollback.

## 6. Client-side re-keying contract

On a surviving device:

- Keep the exact existing room ID.
- Do not clear or replace the local vault master key, MessageCache, VaultStorage, or existing Signal Keychain.
- Detect the peer UID/device change.
- Require explicit user verification in `SecurityVerificationModal` before trusting the replacement Signal identity.
- After approval, establish a fresh Signal session addressed to the peer's new Firebase UID/device. Do not silently trust a changed identity.

On a freshly installed device:

- Treat local vault and Signal keys as new identities.
- Allow new-message communication only after the same explicit peer-verification and fresh-session flow.
- Do not claim old ciphertext is recoverable without an encrypted history backup/transfer.

## 7. Audit and privacy

Audit records may contain only the event, outcome, status code, backup ID, claim-update counts, and timestamp. Never log secrets, authorization headers, raw IPs, UIDs, device IDs, pairing codes, challenge tokens, or config contents.

## 8. Required contract tests

The emulator contract suite must prove at least:

- Same room ID is retained and no replacement room is created.
- Config and conversation membership/device maps are updated atomically.
- `members` and `participants` are exactly equal, including ordering.
- Existing messages, attachments, and other protected subcollections remain untouched.
- Full config and conversation metadata backups are created before the membership change commits.
- Missing, expired, consumed, wrong-IP, wrong-token, or stale-fingerprint challenges cannot mutate either document.
- Invalid/duplicate replacement UIDs and malformed device IDs are rejected.
- A valid operator secret without a surviving-device Firebase ID token cannot rebind membership.
- A non-member Firebase UID or mismatched `deviceId` claim cannot rebind membership.
- The surviving-device ID token is re-verified at confirmation.
- Replacing the surviving slot, replacing both slots, or colliding the replacement UID with the survivor is rejected.
- A failed backup write leaves both source documents unchanged.
- Concurrent confirmation consumes a challenge at most once.
- Claim reconciliation failures produce recoverable partial success and retries do not repeat Firestore mutation.
- Unrelated custom claims survive both claim updates and create/join rollback.
- Audit logs contain no sensitive identifiers or secrets.
- No test contacts production Firebase services or performs a live recovery.

## 9. Release gate

This document is not authorization to deploy. The recovery implementation remains disabled until the ownership-proof protocol is specified, implemented, and reviewed; all contract tests pass against Firebase emulators; client re-keying behavior is implemented and tested; and the user explicitly approves a production release and any live recovery operation.
