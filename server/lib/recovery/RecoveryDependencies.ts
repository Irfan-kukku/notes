import type { Firestore } from 'firebase-admin/firestore';

export interface RecoveryClaimsAdapter {
  read(uid: string): Promise<Record<string, unknown>>;
  write(uid: string, claims: Record<string, unknown>): Promise<void>;
}

export interface RecoveryDependencies {
  db: Firestore;
  claims: RecoveryClaimsAdapter;
  recoverySecret: string;
  now?: () => number;
  randomBytes?: (size: number) => Buffer;
  beforeBackupWrite?: () => void | Promise<void>;
}

export interface RecoveryChallenge {
  challengeId: string;
  challengeToken: string;
  configFingerprint: string;
  expiresAt: number;
}

export interface RecoveryResult {
  success: true;
  backupId: string;
  claimsCleanup: 'complete' | 'partial';
}

export class RecoveryServiceError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 409 | 429,
    message: string
  ) {
    super(message);
    this.name = 'RecoveryServiceError';
  }
}
