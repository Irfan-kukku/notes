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

V1 supports only one lost device replaced with approval from the other surviving paired device. The survivor retains its UID and device binding.

### 2.2 Both-device replacement — disabled in v1

V1 rejects replacing both pair slots or replacing the surviving slot. Both-device-lost recovery remains disabled until a separately specified and reviewed offline recovery-key design exists.

## 3. Authorization and challenge protocol

The endpoint is HTTPS POST only. It accepts the Firebase ID token only in the standard `Authorization: Bearer <ID_TOKEN>` header and the operator secret only in the `X-Pairing-Recovery-Secret` header. These credentials must never be accepted in request bodies, URLs, or query strings. Reject non-HTTPS requests, any query-string parameters, missing/bad authorization, malformed bodies, and unsupported actions with generic errors.

- `PAIRING_RECOVERY_SECRET` must contain at least 32 bytes and is compared using SHA-256 plus constant-time comparison.
- Rate-limit by SHA-256 hash of client IP; never persist raw IP.
- Issue a cryptographically random 32-byte, single-use challenge with a maximum five-minute lifetime. Persist only its SHA-256 token hash.
- Bind the challenge to client-IP hash and deterministic fingerprint of both config and conversation metadata.
- Verify the survivor's live Firebase ID token at both challenge issuance and confirmation. Its UID must be a current pair member and its `deviceId` claim must exactly match `config.devices[uid]`.
- Reject non-member tokens, mismatched device claims, survivor-slot replacement, both-slot replacement, UID collisions, and malformed replacement device IDs.

## 4. Atomic Firestore confirmation

In one transaction, read challenge, config, and existing conversation before writes. Revalidate challenge expiry, consumption, IP, token hash, survivor proof, and combined fingerprint. Validate exactly two unique members and an existing room. Replace the lost UID at the exact same array index in both `config.members` and `conversation.participants`. Validate the new UID (1–128 Firebase UID-safe characters), ensure it does not collide with either current member, and validate the new device ID using the shared 40–64 character Base64URL device-ID rule before any write.

Create a backup containing the complete config and conversation top-level metadata, room ID, source paths, original member UIDs, timestamp, reason, combined fingerprint, and pending claim-reconciliation state. Update config and conversation in place, preserve room ID, createdAt and unrelated metadata, update device maps, and consume the challenge atomically. Do not touch subcollections.

## 5. Custom claims after commit

Only after Firestore commits, add `deviceId: newDeviceId` to the new UID and remove only `deviceId` from the replaced UID. Preserve unrelated custom claims. Never modify the survivor's claims. A claim failure is partial success, not a Firestore rollback. Persist retry state in the backup and make claim reconciliation retryable without replaying the membership transaction.

## 6. Privacy and release gate

Never log secrets, authorization headers, raw IPs, UIDs, device IDs, pairing codes, challenge tokens, or config contents. Tests must run only against Firebase emulators. No production deployment or live recovery without explicit approval after full tests and security review.
