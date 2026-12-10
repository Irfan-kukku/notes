import {
  createHash,
  randomBytes as cryptoRandomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { configFingerprint } from './configFingerprint';
import { validateRecoverySecret } from './recoverySecret';
import {
  RecoveryServiceError,
  type RecoveryChallenge,
  type RecoveryDependencies,
  type RecoveryResult,
} from './RecoveryDependencies';

const CONFIG_PATH = 'privatePair/config';
const CHALLENGE_COLLECTION = 'privatePairRecoveryChallenges';
const BACKUP_COLLECTION = 'privatePairBackups';
const RATE_LIMIT_COLLECTION = 'privatePairRecoveryRateLimits';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS_PER_WINDOW = 10;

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

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Compare a stored SHA-256 hex digest without a data-dependent byte comparison. */
function matchesTokenHash(storedHash: unknown, suppliedToken: string): boolean {
  const validStoredHash = typeof storedHash === 'string' && /^[a-f0-9]{64}$/i.test(storedHash);
  const expected = validStoredHash ? Buffer.from(storedHash as string, 'hex') : Buffer.alloc(32);
  const supplied = Buffer.from(sha256(suppliedToken), 'hex');
  return timingSafeEqual(expected, supplied) && validStoredHash;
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

  private clientIpHash(clientIp: string): string {
    const normalized = typeof clientIp === 'string' ? clientIp.trim() : '';
    if (!normalized || normalized.length > 128) {
      throw new RecoveryServiceError(400, 'Recovery request is invalid.');
    }
    // Raw client IPs are never persisted or logged.
    return sha256(normalized);
  }

  private async recordAttempt(ipHash: string): Promise<void> {
    const ref = this.dependencies.db.collection(RATE_LIMIT_COLLECTION).doc(ipHash);
    const now = this.now();

    await this.dependencies.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const data = snapshot.data();
      const windowStartedAt = typeof data?.windowStartedAt === 'number' ? data.windowStartedAt : 0;
      const attempts = windowStartedAt > now - RATE_WINDOW_MS && typeof data?.attempts === 'number'
        ? data.attempts
        : 0;

      if (attempts >= MAX_ATTEMPTS_PER_WINDOW) {
        throw new RecoveryServiceError(429, 'Recovery rate limit exceeded.');
      }

      transaction.set(ref, {
        windowStartedAt: attempts === 0 ? now : windowStartedAt,
        attempts: attempts + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }

  private verifySecret(suppliedSecret: string): void {
    if (!validateRecoverySecret(this.dependencies.recoverySecret, suppliedSecret)) {
      throw new RecoveryServiceError(401, 'Recovery authorization failed.');
    }
  }

  async requestChallenge(suppliedSecret: string, clientIp: string): Promise<RecoveryChallenge> {
    const ipHash = this.clientIpHash(clientIp);
    await this.recordAttempt(ipHash);
    this.verifySecret(suppliedSecret);

    const configRef = this.dependencies.db.doc(CONFIG_PATH);
    const configSnapshot = await configRef.get();
    if (!configSnapshot.exists) {
      throw new RecoveryServiceError(409, 'Recovery configuration is unavailable.');
    }

    const config = asRecord(configSnapshot.data());
    const fingerprint = configFingerprint(config);
    const token = this.random(32).toString('base64url');
    const challengeId = randomUUID();
    const expiresAt = this.now() + CHALLENGE_TTL_MS;

    await this.dependencies.db.collection(CHALLENGE_COLLECTION).doc(challengeId).create({
      tokenHash: sha256(token),
      configFingerprint: fingerprint,
      ipHash,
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
    clientIp: string;
  }): Promise<RecoveryResult> {
    const ipHash = this.clientIpHash(input.clientIp);
    await this.recordAttempt(ipHash);
    this.verifySecret(input.suppliedSecret);

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.challengeId) ||
      typeof input.challengeToken !== 'string' ||
      input.challengeToken.length < 32 ||
      input.challengeToken.length > 128 ||
      typeof input.expectedFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(input.expectedFingerprint)
    ) {
      throw new RecoveryServiceError(400, 'Recovery challenge is invalid.');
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
        throw new RecoveryServiceError(401, 'Recovery challenge is invalid or expired.');
      }

      const challenge = challengeSnapshot.data()!;
      const config = asRecord(configSnapshot.data());
      const now = this.now();
      const expiresAt = challenge.expiresAt as Timestamp;

      if (
        challenge.consumed === true ||
        !(expiresAt && typeof expiresAt.toMillis === 'function') ||
        expiresAt.toMillis() <= now ||
        challenge.ipHash !== ipHash ||
        !matchesTokenHash(challenge.tokenHash, input.challengeToken) ||
        challenge.configFingerprint !== input.expectedFingerprint ||
        configFingerprint(config) !== input.expectedFingerprint
      ) {
        throw new RecoveryServiceError(401, 'Recovery challenge is invalid or expired.');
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
