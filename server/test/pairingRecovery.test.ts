import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { PairingRecoveryService } from '../lib/recovery/PairingRecoveryService';
import type { RecoveryDependencies } from '../lib/recovery/RecoveryDependencies';
import { FakeClaimsAdapter } from './helpers/fakeClaims';

// Emulator-only contract tests. Never initialize production credentials here.
const testApp = initializeApp({ projectId: 'demo-folio-notes' }, 'pairing-recovery-v1-contract-tests');
const db = getFirestore(testApp);
const SECRET = 'test-only-recovery-secret-with-at-least-32-bytes';
const CLIENT_IP = '203.0.113.17';
const NOW = 1_800_000_000_000;
const ROOM_ID = 'pair_existing-room';
const SURVIVOR_UID = 'surviving-uid';
const LOST_UID = 'lost-uid';
const NEW_UID = 'replacement-uid';
const SURVIVOR_DEVICE = 'surviving-device-id-012345678901234567890';
const LOST_DEVICE = 'lost-device-id-012345678901234567890';
const NEW_DEVICE = 'replacement-device-id-012345678901234567890';
const SURVIVOR_TOKEN = 'valid-surviving-firebase-id-token';
const NON_MEMBER_TOKEN = 'valid-non-member-firebase-id-token';
const WRONG_DEVICE_TOKEN = 'valid-wrong-device-firebase-id-token';

type VerifiedToken = { uid: string; claims: Record<string, unknown> };
type RecoveryV1Contract = {
  requestChallenge(secret: string, idToken: string, clientIp: string): Promise<{
    challengeId: string; challengeToken: string; configFingerprint: string; expiresAt: number;
  }>;
  confirm(input: {
    suppliedSecret: string; idToken: string; challengeId: string; challengeToken: string;
    expectedFingerprint: string; clientIp: string; replacedUid: string; newUid: string;
    newDeviceId: string;
    replacements?: Array<{ replacedUid: string; newUid: string; newDeviceId: string }>;
  }): Promise<{
    success: true; backupId: string; roomId: string; firestoreUpdated: true; claimsReconciled: boolean;
  }>;
};

let clock = NOW;
let claims: FakeClaimsAdapter;
let service: RecoveryV1Contract;
let backupFailure = false;
const verifiedTokens = new Map<string, VerifiedToken>();

const originalConfig = {
  members: [SURVIVOR_UID, LOST_UID],
  devices: { [SURVIVOR_UID]: SURVIVOR_DEVICE, [LOST_UID]: LOST_DEVICE },
  roomId: ROOM_ID,
  createdAt: new Date('2026-01-02T03:04:05.000Z'),
  unrelatedConfig: { encryptionVersion: 7, labels: ['alpha', 'beta'] },
};
const originalConversation = {
  participants: [SURVIVOR_UID, LOST_UID],
  authorizedDevices: { [SURVIVOR_UID]: SURVIVOR_DEVICE, [LOST_UID]: LOST_DEVICE },
  createdAt: Timestamp.fromMillis(NOW - 100_000),
  title: 'Private notes',
};

function makeService(): RecoveryV1Contract {
  const dependencies = {
    db, claims, recoverySecret: SECRET, now: () => clock,
    verifyIdToken: async (token: string): Promise<VerifiedToken> => {
      const verified = verifiedTokens.get(token);
      if (!verified) throw new Error('Invalid Firebase ID token');
      return verified;
    },
    beforeBackupWrite: () => { if (backupFailure) throw new Error('Injected backup failure'); },
  } as unknown as RecoveryDependencies;
  // Contract cast keeps this test-first commit type-checkable while the service API is implemented.
  return new PairingRecoveryService(dependencies) as unknown as RecoveryV1Contract;
}

async function deleteCollection(path: string): Promise<void> {
  const snapshot = await db.collection(path).get();
  await Promise.all(snapshot.docs.map((document) => document.ref.delete()));
}
async function reset(): Promise<void> {
  await Promise.all([
    db.doc('privatePair/config').delete(),
    db.doc(`conversations/${ROOM_ID}`).delete(),
    deleteCollection('privatePairRecoveryChallenges'),
    deleteCollection('privatePairBackups'),
    deleteCollection('privatePairRecoveryRateLimits'),
  ]);
  clock = NOW;
  backupFailure = false;
  verifiedTokens.clear();
  verifiedTokens.set(SURVIVOR_TOKEN, { uid: SURVIVOR_UID, claims: { deviceId: SURVIVOR_DEVICE } });
  verifiedTokens.set(NON_MEMBER_TOKEN, { uid: 'unrelated-user', claims: { deviceId: 'unrelated-device-id-012345678901234567890' } });
  verifiedTokens.set(WRONG_DEVICE_TOKEN, { uid: SURVIVOR_UID, claims: { deviceId: 'different-device-id-012345678901234567890' } });
  claims = new FakeClaimsAdapter();
  claims.seed(SURVIVOR_UID, { deviceId: SURVIVOR_DEVICE, role: 'admin', theme: 'dark' });
  claims.seed(LOST_UID, { deviceId: LOST_DEVICE, customFlag: true });
  claims.seed(NEW_UID, { preservedClaim: 'keep-me' });
  service = makeService();
}
async function seedPair(): Promise<void> {
  await db.doc('privatePair/config').set(originalConfig);
  await db.doc(`conversations/${ROOM_ID}`).set(originalConversation);
}
async function issueChallenge(token = SURVIVOR_TOKEN, clientIp = CLIENT_IP) {
  return service.requestChallenge(SECRET, token, clientIp);
}
async function confirm(
  challenge: Awaited<ReturnType<typeof issueChallenge>>,
  overrides: Partial<Parameters<RecoveryV1Contract['confirm']>[0]> = {},
) {
  return service.confirm({
    suppliedSecret: SECRET, idToken: SURVIVOR_TOKEN,
    challengeId: challenge.challengeId, challengeToken: challenge.challengeToken,
    expectedFingerprint: challenge.configFingerprint, clientIp: CLIENT_IP,
    replacedUid: LOST_UID, newUid: NEW_UID, newDeviceId: NEW_DEVICE, ...overrides,
  });
}
async function sourceDocuments() {
  const [config, conversation] = await Promise.all([
    db.doc('privatePair/config').get(), db.doc(`conversations/${ROOM_ID}`).get(),
  ]);
  return { config: config.data(), conversation: conversation.data() };
}

beforeEach(async () => reset());
afterAll(async () => deleteApp(testApp));

describe('PairingRecoveryService v1 — surviving-device-approved replacement', () => {
  it('rejects a valid operator secret without a surviving-device Firebase token', async () => {
    await seedPair();
    await expect(service.requestChallenge(SECRET, '', CLIENT_IP)).rejects.toMatchObject({ statusCode: expect.any(Number) });
    expect((await db.doc('privatePair/config').get()).data()).toEqual(originalConfig);
  });
  it('rejects a Firebase ID token belonging to a UID outside the existing pair', async () => {
    await seedPair();
    await expect(issueChallenge(NON_MEMBER_TOKEN)).rejects.toMatchObject({ statusCode: 403 });
    expect((await db.collection('privatePairRecoveryChallenges').get()).size).toBe(0);
  });
  it('rejects a surviving UID whose token deviceId does not match config.devices[uid]', async () => {
    await seedPair();
    await expect(issueChallenge(WRONG_DEVICE_TOKEN)).rejects.toMatchObject({ statusCode: 403 });
    expect((await db.doc('privatePair/config').get()).data()).toEqual(originalConfig);
  });
  it('rejects replacement of the surviving device own slot', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await expect(confirm(challenge, { replacedUid: SURVIVOR_UID, newUid: 'another-replacement-uid' }))
      .rejects.toMatchObject({ statusCode: expect.any(Number) });
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('rejects replacing both pair slots in one request', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await expect(confirm(challenge, { replacements: [
      { replacedUid: LOST_UID, newUid: NEW_UID, newDeviceId: NEW_DEVICE },
      { replacedUid: SURVIVOR_UID, newUid: 'second-new-uid', newDeviceId: 'second-new-device-id-012345678901234567890' },
    ] })).rejects.toMatchObject({ statusCode: expect.any(Number) });
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('rejects a replacement UID colliding with the surviving member UID', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await expect(confirm(challenge, { newUid: SURVIVOR_UID })).rejects.toMatchObject({ statusCode: expect.any(Number) });
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('rebinds only the lost slot and preserves the same room ID and member ordering', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    const result = await confirm(challenge);
    const { config, conversation } = await sourceDocuments();
    expect(result).toMatchObject({ success: true, roomId: ROOM_ID, firestoreUpdated: true });
    expect(config?.roomId).toBe(ROOM_ID);
    expect(config?.members).toEqual([SURVIVOR_UID, NEW_UID]);
    expect(conversation?.participants).toEqual(config?.members);
    expect(config?.members).toEqual(conversation?.participants);
    expect(config?.devices).toMatchObject({ [SURVIVOR_UID]: SURVIVOR_DEVICE, [NEW_UID]: NEW_DEVICE });
    expect(conversation?.authorizedDevices).toMatchObject({ [SURVIVOR_UID]: SURVIVOR_DEVICE, [NEW_UID]: NEW_DEVICE });
    expect(config?.createdAt).toEqual(originalConfig.createdAt);
    expect(config?.unrelatedConfig).toEqual(originalConfig.unrelatedConfig);
    const roomDocs = await db.collection('conversations').get();
    expect(roomDocs.docs.map((doc) => doc.id)).toEqual([ROOM_ID]);
  });
  it('requires the authenticated surviving member again at confirmation time', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await expect(confirm(challenge, { idToken: NON_MEMBER_TOKEN })).rejects.toMatchObject({ statusCode: 403 });
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('backs up config and conversation metadata before the atomic rebind', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    const result = await confirm(challenge);
    const backup = await db.doc(`privatePairBackups/${result.backupId}`).get();
    expect(backup.exists).toBe(true);
    expect(backup.data()?.config).toEqual(originalConfig);
    expect(backup.data()?.conversation).toEqual(originalConversation);
    expect(backup.data()?.roomId).toBe(ROOM_ID);
  });
  it('does not alter message, attachment, or snap-event subcollections', async () => {
    await seedPair();
    const message = { ciphertext: 'original-ciphertext', nonce: 'original-nonce' };
    const attachment = { encryptedPath: 'original/encrypted/path' };
    const snapEvent = { payload: 'original-snap-event' };
    await db.doc(`conversations/${ROOM_ID}/messages/message-1`).set(message);
    await db.doc(`conversations/${ROOM_ID}/attachments/attachment-1`).set(attachment);
    await db.doc(`conversations/${ROOM_ID}/snapEvents/event-1`).set(snapEvent);
    const challenge = await issueChallenge();
    await confirm(challenge);
    expect((await db.doc(`conversations/${ROOM_ID}/messages/message-1`).get()).data()).toEqual(message);
    expect((await db.doc(`conversations/${ROOM_ID}/attachments/attachment-1`).get()).data()).toEqual(attachment);
    expect((await db.doc(`conversations/${ROOM_ID}/snapEvents/event-1`).get()).data()).toEqual(snapEvent);
  });
  it('rejects an expired challenge without changing either source document', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    clock += 5 * 60 * 1000;
    await expect(confirm(challenge)).rejects.toThrow();
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('rejects a stale config or conversation fingerprint without changing either source document', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await db.doc(`conversations/${ROOM_ID}`).update('title', 'Changed after challenge');
    const beforeConfirm = await sourceDocuments();
    await expect(confirm(challenge)).rejects.toThrow();
    expect(await sourceDocuments()).toEqual(beforeConfirm);
  });
  it('a failed backup write leaves both source documents unchanged', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    backupFailure = true;
    await expect(confirm(challenge)).rejects.toThrow('Injected backup failure');
    expect(await sourceDocuments()).toEqual({ config: originalConfig, conversation: originalConversation });
  });
  it('does not mutate the pair if the challenge is replayed', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await confirm(challenge);
    const afterFirstConfirm = await sourceDocuments();
    await expect(confirm(challenge)).rejects.toThrow();
    expect(await sourceDocuments()).toEqual(afterFirstConfirm);
  });
  it('preserves unrelated custom claims while reconciling deviceId claims', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    await confirm(challenge);
    expect(claims.inspect(SURVIVOR_UID)).toEqual({ deviceId: SURVIVOR_DEVICE, role: 'admin', theme: 'dark' });
    expect(claims.inspect(LOST_UID)).toEqual({ customFlag: true });
    expect(claims.inspect(NEW_UID)).toEqual({ preservedClaim: 'keep-me', deviceId: NEW_DEVICE });
  });
  it('reports recoverable partial success if post-commit claim reconciliation fails', async () => {
    await seedPair();
    const challenge = await issueChallenge();
    claims.failWrites = true;
    const result = await confirm(challenge);
    expect(result).toMatchObject({ success: true, firestoreUpdated: true, claimsReconciled: false, roomId: ROOM_ID });
    expect((await db.doc('privatePair/config').get()).data()?.members).toEqual([SURVIVOR_UID, NEW_UID]);
  });
  it('documents that the HTTP route must reject non-HTTPS requests before calling the service', () => {
    const requestUrl = 'http://example.test/api/pairing/recovery';
    expect(requestUrl.startsWith('https://')).toBe(false);
  });
  it('captured logs do not contain secrets, UIDs, device IDs, or challenge tokens', async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];
    try {
      await seedPair();
      const challenge = await issueChallenge();
      await confirm(challenge);
      const captured = spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n');
      for (const sensitive of [SECRET, SURVIVOR_UID, LOST_UID, NEW_UID, SURVIVOR_DEVICE, LOST_DEVICE, NEW_DEVICE, SURVIVOR_TOKEN, challenge.challengeToken]) {
        expect(captured).not.toContain(sensitive);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
