import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { PairingRecoveryService } from '../lib/recovery/PairingRecoveryService';
import type { RecoveryDependencies } from '../lib/recovery/RecoveryDependencies';
import { FakeClaimsAdapter } from './helpers/fakeClaims';

// The environment guard in helpers/emulator.ts runs before this test file.
// This app deliberately uses projectId only: never the production service-account helper.
const testApp = initializeApp({ projectId: 'demo-folio-notes' }, 'pairing-recovery-contract-tests');
const db = getFirestore(testApp);
const SECRET = 'test-only-recovery-secret-with-at-least-32-bytes';
const CLIENT_IP = '203.0.113.17';
const NOW = 1_800_000_000_000;

let clock = NOW;
let claims: FakeClaimsAdapter;
let service: PairingRecoveryService;
let backupFailure = false;

const originalConfig = {
  members: ['former-uid-one', 'former-uid-two'],
  devices: {
    'former-uid-one': 'device-secret-one',
    'former-uid-two': 'device-secret-two',
  },
  roomId: 'pair_existing-room',
  createdAt: new Date('2026-01-02T03:04:05.000Z'),
  nested: { encryption: { version: 7, enabled: true }, labels: ['alpha', 'beta'] },
};

function dependencies(overrides: Partial<RecoveryDependencies> = {}): RecoveryDependencies {
  return {
    db,
    claims,
    recoverySecret: SECRET,
    now: () => clock,
    beforeBackupWrite: () => {
      if (backupFailure) throw new Error('Injected backup failure');
    },
    ...overrides,
  };
}

async function deleteCollection(path: string): Promise<void> {
  const snapshot = await db.collection(path).get();
  await Promise.all(snapshot.docs.map((document) => document.ref.delete()));
}

async function reset(): Promise<void> {
  await Promise.all([
    db.doc('privatePair/config').delete(),
    db.doc('conversations/pair_existing-room').delete(),
    deleteCollection('privatePairRecoveryChallenges'),
    deleteCollection('privatePairBackups'),
    deleteCollection('privatePairRecoveryRateLimits'),
  ]);
  clock = NOW;
  backupFailure = false;
  claims = new FakeClaimsAdapter();
  claims.seed('former-uid-one', { deviceId: 'device-secret-one', role: 'admin', theme: 'dark' });
  claims.seed('former-uid-two', { deviceId: 'device-secret-two', customFlag: true });
  service = new PairingRecoveryService(dependencies());
}

async function seedConfig(): Promise<void> {
  await db.doc('privatePair/config').set(originalConfig);
}

async function issueChallenge(clientIp = CLIENT_IP) {
  return service.requestChallenge(SECRET, clientIp);
}

async function confirm(
  challenge: Awaited<ReturnType<typeof issueChallenge>>,
  clientIp = CLIENT_IP
) {
  return service.confirm({
    suppliedSecret: SECRET,
    challengeId: challenge.challengeId,
    challengeToken: challenge.challengeToken,
    expectedFingerprint: challenge.configFingerprint,
    clientIp,
  });
}

async function counts() {
  const [challenges, backups] = await Promise.all([
    db.collection('privatePairRecoveryChallenges').get(),
    db.collection('privatePairBackups').get(),
  ]);
  return { challenges: challenges.size, backups: backups.size };
}

beforeEach(async () => reset());
afterAll(async () => deleteApp(testApp));

describe('PairingRecoveryService', () => {
  it('invalid secret makes no recovery writes', async () => {
    await seedConfig();
    await expect(service.requestChallenge('wrong-secret', CLIENT_IP)).rejects.toThrow('Recovery authorization failed');
    expect(await counts()).toEqual({ challenges: 0, backups: 0 });
    expect((await db.doc('privatePair/config').get()).exists).toBe(true);
  });

  it('expired challenge makes no reset', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    clock += 5 * 60 * 1000;
    await expect(confirm(challenge)).rejects.toThrow();
    expect((await db.doc('privatePair/config').get()).exists).toBe(true);
    expect((await counts()).backups).toBe(0);
  });

  it('reused challenge cannot reset a second time', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    expect((await confirm(challenge)).success).toBe(true);
    await expect(confirm(challenge)).rejects.toThrow();
    expect((await counts()).backups).toBe(1);
  });

  it('changed config fingerprint blocks confirmation', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    await db.doc('privatePair/config').update('nested.encryption.version', 8);
    await expect(confirm(challenge)).rejects.toThrow();
    expect((await db.doc('privatePair/config').get()).exists).toBe(true);
    expect((await counts()).backups).toBe(0);
  });

  it('missing config creates no backup', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    await db.doc('privatePair/config').delete();
    await expect(confirm(challenge)).rejects.toThrow();
    expect((await counts()).backups).toBe(0);
  });

  it('backup-write failure prevents config deletion', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    backupFailure = true;
    await expect(confirm(challenge)).rejects.toThrow('Injected backup failure');
    expect((await db.doc('privatePair/config').get()).exists).toBe(true);
    expect((await counts()).backups).toBe(0);
  });

  it('two simultaneous confirmations produce exactly one successful reset', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    const results = await Promise.allSettled([confirm(challenge), confirm(challenge)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await counts()).backups).toBe(1);
    expect((await db.doc('privatePair/config').get()).exists).toBe(false);
  });

  it('backup contains the complete original configuration and safe audit metadata', async () => {
    await seedConfig();
    const originalStoredConfig = (await db.doc('privatePair/config').get()).data();
    const challenge = await issueChallenge();
    const result = await confirm(challenge);
    const backup = await db.doc(`privatePairBackups/${result.backupId}`).get();
    expect(backup.exists).toBe(true);
    expect(backup.data()?.config).toEqual(originalStoredConfig);
    expect(backup.data()?.audit).toMatchObject({
      schemaVersion: 1,
      operation: 'pairing-config-recovery',
    });
    expect(backup.data()?.audit.createdAt).toBeDefined();
  });

  it('conversations remain byte-for-byte unchanged', async () => {
    const conversation = {
      participants: ['former-uid-one', 'former-uid-two'],
      messages: [{ id: 'm1', ciphertext: 'unchanged-ciphertext', nonce: 'unchanged-nonce' }],
      metadata: { version: 3 },
    };
    await db.doc('conversations/pair_existing-room').set(conversation);
    await seedConfig();
    const before = (await db.doc('conversations/pair_existing-room').get()).data();
    const challenge = await issueChallenge();
    await confirm(challenge);
    const after = (await db.doc('conversations/pair_existing-room').get()).data();
    expect(after).toEqual(before);
  });

  it('claim cleanup failure returns partial success without undoing committed reset', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    claims.failWrites = true;
    const result = await confirm(challenge);
    expect(result).toMatchObject({ success: true, claimsCleanup: 'partial' });
    expect((await db.doc('privatePair/config').get()).exists).toBe(false);
    expect((await db.doc(`privatePairBackups/${result.backupId}`).get()).exists).toBe(true);
  });

  it('unrelated custom claims survive deviceId cleanup', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    const result = await confirm(challenge);
    expect(result.claimsCleanup).toBe('complete');
    expect(claims.inspect('former-uid-one')).toEqual({ role: 'admin', theme: 'dark' });
    expect(claims.inspect('former-uid-two')).toEqual({ customFlag: true });
  });

  it('captured logs contain no secrets, device IDs, UIDs, pairing codes or config values', async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];
    try {
      await seedConfig();
      const challenge = await issueChallenge();
      await confirm(challenge);
      const captured = spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n');
      for (const sensitive of [
        SECRET,
        'former-uid-one',
        'former-uid-two',
        'device-secret-one',
        'device-secret-two',
        'pair_existing-room',
        'unchanged-ciphertext',
      ]) expect(captured).not.toContain(sensitive);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it('stores only a challenge-token hash and expires exactly five minutes after issue', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    const stored = (await db.doc(`privatePairRecoveryChallenges/${challenge.challengeId}`).get()).data();
    expect(stored?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored?.tokenHash).not.toBe(challenge.challengeToken);
    expect(stored?.ipHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(challenge.challengeToken);
    expect(JSON.stringify(stored)).not.toContain(CLIENT_IP);
    expect(challenge.expiresAt - clock).toBe(5 * 60 * 1000);
  });

  it('challenge cannot be confirmed from a different client IP', async () => {
    await seedConfig();
    const challenge = await issueChallenge();
    await expect(confirm(challenge, '203.0.113.18')).rejects.toThrow('Recovery challenge is invalid');
    expect((await db.doc('privatePair/config').get()).exists).toBe(true);
    expect((await counts()).backups).toBe(0);
  });

  it('rate-limits attempts using only a hashed client IP identifier', async () => {
    await seedConfig();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await issueChallenge();
    }
    await expect(issueChallenge()).rejects.toMatchObject({ statusCode: 429 });
    const rateLimits = await db.collection('privatePairRecoveryRateLimits').get();
    expect(rateLimits.size).toBe(1);
    expect(rateLimits.docs[0].id).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(rateLimits.docs[0].data())).not.toContain(CLIENT_IP);
  });
});
