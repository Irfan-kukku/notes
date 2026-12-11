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

type RecordValue = Record<string, unknown>;
type VerifiedToken = { uid: string; claims: RecordValue };

function asRecord(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecoveryServiceError(409, 'Recovery configuration is unavailable.');
  }
  return value as RecordValue;
}
function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function matchesTokenHash(storedHash: unknown, suppliedToken: string): boolean {
  const valid = typeof storedHash === 'string' && /^[a-f0-9]{64}$/i.test(storedHash);
  const expected = valid ? Buffer.from(storedHash as string, 'hex') : Buffer.alloc(32);
  const supplied = Buffer.from(sha256(suppliedToken), 'hex');
  return timingSafeEqual(expected, supplied) && valid;
}
function isValidUid(uid: unknown): uid is string {
  return typeof uid === 'string' && uid.length >= 1 && uid.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(uid);
}
function requireDeviceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(value)) {
    throw new RecoveryServiceError(400, 'Replacement device identity is invalid.');
  }
  return value;
}
function getMembers(config: RecordValue): [string, string] {
  if (!Array.isArray(config.members) || config.members.length !== 2 ||
      !config.members.every(isValidUid) || config.members[0] === config.members[1]) {
    throw new RecoveryServiceError(409, 'Recovery pair configuration is invalid.');
  }
  return [config.members[0], config.members[1]];
}
function combinedFingerprint(config: RecordValue, conversation: RecordValue): string {
  return configFingerprint({ config, conversation });
}

export class PairingRecoveryService {
  private readonly now: () => number;
  private readonly random: (size: number) => Buffer;

  constructor(private readonly dependencies: RecoveryDependencies) {
    this.now = dependencies.now ?? Date.now;
    this.random = dependencies.randomBytes ?? cryptoRandomBytes;
    if (Buffer.byteLength(dependencies.recoverySecret, 'utf8') < 32) {
      throw new Error('PAIRING_RECOVERY_SECRET must contain at least 32 bytes.');
    }
    if (!dependencies.verifyIdToken) throw new Error('Firebase ID token verification is required.');
  }

  private clientIpHash(clientIp: string): string {
    const normalized = typeof clientIp === 'string' ? clientIp.trim() : '';
    if (!normalized || normalized.length > 128) {
      throw new RecoveryServiceError(400, 'Recovery request is invalid.');
    }
    return sha256(normalized);
  }

  private async recordAttempt(ipHash: string): Promise<void> {
    const ref = this.dependencies.db.collection(RATE_LIMIT_COLLECTION).doc(ipHash);
    const now = this.now();
    await this.dependencies.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const data = snapshot.data();
      const started = typeof data?.windowStartedAt === 'number' ? data.windowStartedAt : 0;
      const attempts = started > now - RATE_WINDOW_MS && typeof data?.attempts === 'number'
        ? data.attempts : 0;
      if (attempts >= MAX_ATTEMPTS_PER_WINDOW) {
        throw new RecoveryServiceError(429, 'Recovery rate limit exceeded.');
      }
      transaction.set(ref, {
        windowStartedAt: attempts === 0 ? now : started,
        attempts: attempts + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }

  private verifySecret(secret: string): void {
    if (!validateRecoverySecret(this.dependencies.recoverySecret, secret)) {
      throw new RecoveryServiceError(401, 'Recovery authorization failed.');
    }
  }

  private async verifySurvivor(idToken: string, config: RecordValue): Promise<VerifiedToken> {
    if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) {
      throw new RecoveryServiceError(401, 'Surviving-device authorization is required.');
    }
    let verified: VerifiedToken;
    try {
      verified = await this.dependencies.verifyIdToken!(idToken);
    } catch {
      throw new RecoveryServiceError(401, 'Surviving-device authorization failed.');
    }
    const members = getMembers(config);
    const devices = asRecord(config.devices);
    if (!isValidUid(verified.uid) || !members.includes(verified.uid) ||
        typeof verified.claims.deviceId !== 'string' ||
        verified.claims.deviceId !== devices[verified.uid]) {
      throw new RecoveryServiceError(403, 'Surviving-device authorization failed.');
    }
    return verified;
  }

  async requestChallenge(
    suppliedSecret: string,
    idToken: string,
    clientIp: string
  ): Promise<RecoveryChallenge> {
    const ipHash = this.clientIpHash(clientIp);
    await this.recordAttempt(ipHash);
    this.verifySecret(suppliedSecret);

    const configSnapshot = await this.dependencies.db.doc(CONFIG_PATH).get();
    if (!configSnapshot.exists) throw new RecoveryServiceError(409, 'Recovery configuration is unavailable.');
    const config = asRecord(configSnapshot.data());
    const survivor = await this.verifySurvivor(idToken, config);
    const roomId = config.roomId;
    if (typeof roomId !== 'string' || !/^pair_[A-Za-z0-9_-]+$/.test(roomId)) {
      throw new RecoveryServiceError(409, 'Recovery conversation is unavailable.');
    }
    const conversationSnapshot = await this.dependencies.db.doc(`conversations/${roomId}`).get();
    if (!conversationSnapshot.exists) throw new RecoveryServiceError(409, 'Recovery conversation is unavailable.');
    const conversation = asRecord(conversationSnapshot.data());
    const members = getMembers(config);
    if (!Array.isArray(conversation.participants) ||
        JSON.stringify(conversation.participants) !== JSON.stringify(members)) {
      throw new RecoveryServiceError(409, 'Recovery conversation membership is inconsistent.');
    }
    const fingerprint = combinedFingerprint(config, conversation);
    const token = this.random(32).toString('base64url');
    const challengeId = randomUUID();
    const expiresAt = this.now() + CHALLENGE_TTL_MS;
    await this.dependencies.db.collection(CHALLENGE_COLLECTION).doc(challengeId).create({
      tokenHash: sha256(token), configFingerprint: fingerprint, ipHash,
      survivorUid: survivor.uid, survivorDeviceId: survivor.claims.deviceId,
      roomId, expiresAt: Timestamp.fromMillis(expiresAt), consumed: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { challengeId, challengeToken: token, configFingerprint: fingerprint, expiresAt };
  }

  async confirm(input: {
    suppliedSecret: string;
    idToken: string;
    challengeId: string;
    challengeToken: string;
    expectedFingerprint: string;
    clientIp: string;
    replacedUid: string;
    newUid: string;
    newDeviceId: string;
    replacements?: Array<{ replacedUid: string; newUid: string; newDeviceId: string }>;
  }): Promise<RecoveryResult> {
    const ipHash = this.clientIpHash(input.clientIp);
    await this.recordAttempt(ipHash);
    this.verifySecret(input.suppliedSecret);
    if (input.replacements !== undefined || !isValidUid(input.replacedUid) ||
        !isValidUid(input.newUid) || input.replacedUid === input.newUid ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.challengeId) ||
        typeof input.challengeToken !== 'string' || input.challengeToken.length < 32 ||
        input.challengeToken.length > 128 || !/^[a-f0-9]{64}$/i.test(input.expectedFingerprint)) {
      throw new RecoveryServiceError(400, 'Recovery request is invalid.');
    }
    const newDeviceId = requireDeviceId(input.newDeviceId);
    const db = this.dependencies.db;
    const challengeRef = db.collection(CHALLENGE_COLLECTION).doc(input.challengeId);
    const configRef = db.doc(CONFIG_PATH);
    const backupRef = db.collection(BACKUP_COLLECTION).doc();
    let roomId = '';
    let replacedUid = '';
    let newUid = '';
    let oldDeviceId = '';

    await db.runTransaction(async (transaction) => {
      const challengeSnapshot = await transaction.get(challengeRef);
      const configSnapshot = await transaction.get(configRef);
      if (!challengeSnapshot.exists || !configSnapshot.exists) {
        throw new RecoveryServiceError(401, 'Recovery challenge is invalid or expired.');
      }
      const challenge = challengeSnapshot.data()!;
      const config = asRecord(configSnapshot.data());
      const survivor = await this.verifySurvivor(input.idToken, config);
      const members = getMembers(config);
      const devices = asRecord(config.devices);
      roomId = typeof config.roomId === 'string' ? config.roomId : '';
      if (!/^pair_[A-Za-z0-9_-]+$/.test(roomId)) throw new RecoveryServiceError(409, 'Recovery conversation is unavailable.');
      const conversationRef = db.doc(`conversations/${roomId}`);
      const conversationSnapshot = await transaction.get(conversationRef);
      if (!conversationSnapshot.exists) throw new RecoveryServiceError(409, 'Recovery conversation is unavailable.');
      const conversation = asRecord(conversationSnapshot.data());
      const now = this.now();
      const expiresAt = challenge.expiresAt as Timestamp;
      if (challenge.consumed === true ||
          !(expiresAt && typeof expiresAt.toMillis === 'function') ||
          expiresAt.toMillis() <= now || challenge.ipHash !== ipHash ||
          !matchesTokenHash(challenge.tokenHash, input.challengeToken) ||
          challenge.configFingerprint !== input.expectedFingerprint ||
          combinedFingerprint(config, conversation) !== input.expectedFingerprint ||
          challenge.roomId !== roomId || challenge.survivorUid !== survivor.uid ||
          challenge.survivorDeviceId !== survivor.claims.deviceId) {
        throw new RecoveryServiceError(401, 'Recovery challenge is invalid or expired.');
      }
      if (!Array.isArray(conversation.participants) ||
          JSON.stringify(conversation.participants) !== JSON.stringify(members)) {
        throw new RecoveryServiceError(409, 'Recovery conversation membership is inconsistent.');
      }
      if (input.replacedUid === survivor.uid || !members.includes(input.replacedUid) ||
          input.newUid === survivor.uid || members.includes(input.newUid)) {
        throw new RecoveryServiceError(403, 'The requested replacement is not permitted.');
      }
      const slot = members.indexOf(input.replacedUid);
      const nextMembers = [...members];
      nextMembers[slot] = input.newUid;
      const nextDevices = { ...devices };
      oldDeviceId = typeof nextDevices[input.replacedUid] === 'string' ? String(nextDevices[input.replacedUid]) : '';
      delete nextDevices[input.replacedUid];
      nextDevices[input.newUid] = newDeviceId;
      const authorizedDevices = asRecord(conversation.authorizedDevices);
      const nextAuthorizedDevices = { ...authorizedDevices };
      delete nextAuthorizedDevices[input.replacedUid];
      nextAuthorizedDevices[input.newUid] = newDeviceId;
      await this.dependencies.beforeBackupWrite?.();
      transaction.create(backupRef, {
        config, conversation, roomId,
        sourcePaths: [CONFIG_PATH, `conversations/${roomId}`],
        originalMemberUids: members,
        createdAt: Timestamp.fromMillis(now),
        reason: 'surviving-device-approved-single-device-replacement',
        configFingerprint: input.expectedFingerprint,
        claimReconciliation: {
          status: 'pending',
          survivorUid: survivor.uid,
          replacedUid: input.replacedUid,
          newUid: input.newUid,
          newDeviceId,
          oldDeviceId,
          attempts: 0,
        },
      });
      transaction.update(configRef, {
        members: nextMembers, devices: nextDevices,
        recoveredAt: Timestamp.fromMillis(now), recoveryBackupId: backupRef.id,
      });
      transaction.update(conversationRef, {
        participants: nextMembers,
        authorizedDevices: nextAuthorizedDevices,
        deviceRecovery: {
          status: 'verification-required',
          replacedUid: input.replacedUid,
          replacementUid: input.newUid,
          createdAt: Timestamp.fromMillis(now),
        },
      });
      transaction.update(challengeRef, {
        consumed: true, consumedAt: Timestamp.fromMillis(now), backupId: backupRef.id,
      });
      replacedUid = input.replacedUid;
      newUid = input.newUid;
    });

    let failed = 0;
    try {
      const newClaims = await this.dependencies.claims.read(newUid);
      await this.dependencies.claims.write(newUid, { ...newClaims, deviceId: newDeviceId });
    } catch { failed += 1; }
    try {
      const oldClaims = await this.dependencies.claims.read(replacedUid);
      const { deviceId: _removed, ...preserved } = oldClaims;
      await this.dependencies.claims.write(replacedUid, preserved);
    } catch { failed += 1; }
    try {
      await db.doc(`${BACKUP_COLLECTION}/${backupRef.id}`).update({
        'claimReconciliation.status': failed === 0 ? 'complete' : 'pending',
        'claimReconciliation.failedCount': failed,
        'claimReconciliation.attempts': FieldValue.increment(1),
        'claimReconciliation.updatedAt': FieldValue.serverTimestamp(),
      });
    } catch { failed += 1; }
    return {
      success: true,
      backupId: backupRef.id,
      roomId,
      firestoreUpdated: true,
      claimsReconciled: failed === 0,
      failedClaimCount: failed,
    };
  }
  /** Retry Auth claim reconciliation from the durable backup; never replays membership writes. */
  async retryClaimReconciliation(backupId: string): Promise<{ claimsReconciled: boolean; failedClaimCount: number }> {
    if (typeof backupId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(backupId)) {
      throw new RecoveryServiceError(400, 'Recovery backup reference is invalid.');
    }
    const backupRef = this.dependencies.db.doc(`${BACKUP_COLLECTION}/${backupId}`);
    const snapshot = await backupRef.get();
    if (!snapshot.exists) throw new RecoveryServiceError(409, 'Recovery backup is unavailable.');
    const backup = asRecord(snapshot.data());
    const state = asRecord(backup.claimReconciliation);
    if (state.status === 'complete') return { claimsReconciled: true, failedClaimCount: 0 };
    const newUid = state.newUid;
    const replacedUid = state.replacedUid;
    const newDeviceId = state.newDeviceId;
    if (!isValidUid(newUid) || !isValidUid(replacedUid) || typeof newDeviceId !== 'string') {
      throw new RecoveryServiceError(409, 'Recovery claim-reconciliation record is invalid.');
    }
    let failed = 0;
    try {
      const current = await this.dependencies.claims.read(newUid);
      await this.dependencies.claims.write(newUid, { ...current, deviceId: newDeviceId });
    } catch { failed += 1; }
    try {
      const current = await this.dependencies.claims.read(replacedUid);
      const { deviceId: _removed, ...preserved } = current;
      await this.dependencies.claims.write(replacedUid, preserved);
    } catch { failed += 1; }
    await backupRef.update({
      'claimReconciliation.status': failed === 0 ? 'complete' : 'pending',
      'claimReconciliation.failedCount': failed,
      'claimReconciliation.attempts': FieldValue.increment(1),
      'claimReconciliation.updatedAt': FieldValue.serverTimestamp(),
    });
    return { claimsReconciled: failed === 0, failedClaimCount: failed };
  }

}
