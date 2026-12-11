import type { Firestore } from 'firebase-admin/firestore';

export interface RecoveryClaimsAdapter {
  read(uid: string): Promise<Record<string, unknown>>;
  write(uid: string, claims: Record<string, unknown>): Promise<void>;
}

export interface RecoveryDependencies {
  db: Firestore;
  claims: RecoveryClaimsAdapter;
  recoverySecret: string;
  verifyIdToken: (idToken: string) => Promise<{ uid: string; claims: Record<string, unknown> }>;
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
  roomId: string;
  firestoreUpdated: true;
  claimsReconciled: boolean;
  failedClaimCount: number;
  survivorUid: string;
}

export class RecoveryServiceError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 409 | 429,
    message: string
  ) {
    super(message);
    this.name = 'RecoveryServiceError';
  }
}
