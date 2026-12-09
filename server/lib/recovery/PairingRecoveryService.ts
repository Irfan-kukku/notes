import { randomBytes as cryptoRandomBytes, randomUUID } from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { configFingerprint } from './configFingerprint';
import { validateRecoverySecret } from './recoverySecret';
import type { RecoveryChallenge, RecoveryDependencies, RecoveryResult } from './RecoveryDependencies';

const CONFIG_PATH = 'privatePair/config';
const CHALLENGE_COLLECTION = 'privatePairRecoveryChallenges';
const BACKUP_COLLECTION = 'privatePairBackups';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Recovery configuration is invalid.');
  }
  return value as Record<string, unknown>;
}

function formerMemberUids(config: Record<string, unknown>): string[] {
  const members = config.members;
  if (!Array.isArray(members)) return [];
  return [...new Set(members.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0))];
}

export class PairingRecoveryService {
  private readonly now: () => number;
  private readonly random: (size: number) => Buffer;

  constructor(private readonly dependencies: RecoveryDependencies) {
    this.now = dependencies.now ?? Date.now;
    this.random = dependencies.randomBytes ?? cryptoRandomBytes;
    // Fail closed at construction if the server secret is absent or too short.
    if (Buffer.byteLength(dependencies.recoverySecret, 'utf8') < 32) {
      throw new Error('PAIRING_RECOVERY_SECRET must contain at least 32 bytes.');
    }
  }

  private verifySecret(suppliedSecret: string): void {
    if (!validateRecoverySecret(this.dependencies.recoverySecret, suppliedSecret)) {
      throw new Error('Recovery authorization failed.');
    }
  }

  async requestChallenge(suppliedSecret: string): Promise<RecoveryChallenge> {
    this.verifySecret(suppliedSecret);
    const configRef = this.dependencies.db.doc(CONFIG_PATH);
    const configSnapshot = await configRef.get();
    if (!configSnapshot.exists) throw new Error('Recovery configuration is unavailable.');
    const config = asRecord(configSnapshot.data());
    const fingerprint = configFingerprint(config);
    const token = this.random(32).toString('base64url');
    const challengeId = randomUUID();
    const expiresAt = this.now() + CHALLENGE_TTL_MS;

    await this.dependencies.db.collection(CHALLENGE_COLLECTION).doc(challengeId).create({
      tokenHash: configFingerprint({ token }),
      configFingerprint: fingerprint,
      expiresAt: Timestamp.fromMillis(expiresAt),
      consumed: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { challengeId, challengeToken: token, configFingerprint: fingerprint, expiresAt };
  }

  async confirm(input: {
    suppliedSecret: string;
    challengeId: string;
    challengeToken: string;
    expectedFingerprint: string;
  }): Promise<RecoveryResult> {
    this.verifySecret(input.suppliedSecret);
    if (!input.challengeId || !input.challengeToken || !input.expectedFingerprint) {
      throw new Error('Recovery challenge is invalid.');
    }

    const db = this.dependencies.db;
    const challengeRef = db.collection(CHALLENGE_COLLECTION).doc(input.challengeId);
    const configRef = db.doc(CONFIG_PATH);
    const backupRef = db.collection(BACKUP_COLLECTION).doc();
    let formerMembers: string[] = [];

    await db.runTransaction(async (transaction) => {
      const challengeSnapshot = await transaction.get(challengeRef);
      const configSnapshot = await transaction.get(configRef);
      if (!challengeSnapshot.exists || !configSnapshot.exists) {
        throw new Error('Recovery challenge or configuration is unavailable.');
      }

      const challenge = challengeSnapshot.data()!;
      const config = asRecord(configSnapshot.data());
      const now = this.now();
      const expiresAt = challenge.expiresAt as Timestamp;
      const tokenHash = configFingerprint({ token: input.challengeToken });

      if (challenge.consumed === true ||
          !(expiresAt && typeof expiresAt.toMillis === 'function') ||
          expiresAt.toMillis() <= now ||
          challenge.tokenHash !== tokenHash ||
          challenge.configFingerprint !== input.expectedFingerprint ||
          configFingerprint(config) !== input.expectedFingerprint) {
        throw new Error('Recovery challenge is invalid or expired.');
      }

      formerMembers = formerMemberUids(config);
      await this.dependencies.beforeBackupWrite?.();
      transaction.create(backupRef, {
        config,
        audit: {
          schemaVersion: 1,
          createdAt: Timestamp.fromMillis(now),
          operation: 'pairing-config-recovery',
        },
      });
      transaction.delete(configRef);
      transaction.update(challengeRef, {
        consumed: true,
        consumedAt: Timestamp.fromMillis(now),
      });
    });

    let claimsCleanup: RecoveryResult['claimsCleanup'] = 'complete';
    for (const uid of formerMembers) {
      try {
        const claims = await this.dependencies.claims.read(uid);
        if (Object.prototype.hasOwnProperty.call(claims, 'deviceId')) {
          const { deviceId: _deviceId, ...unrelatedClaims } = claims;
          await this.dependencies.claims.write(uid, unrelatedClaims);
        }
      } catch {
        claimsCleanup = 'partial';
      }
    }

    return { success: true, backupId: backupRef.id, claimsCleanup };
  }
}
