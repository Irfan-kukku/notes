import QuickCrypto from 'react-native-quick-crypto';

const VERIFICATION_VERSION = 'FOLIO-NOTES-PEER-VERIFICATION-V1';

function sha256(value: string): string {
  return QuickCrypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function identityEntry(userId: string, identityKeyBase64: string): string {
  if (!userId || userId.length > 128 || !/^[A-Za-z0-9_-]+$/.test(userId)) {
    throw new Error('A valid Folio Notes user ID is required for verification.');
  }
  if (!identityKeyBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(identityKeyBase64)) {
    throw new Error('A valid public identity key is required for verification.');
  }
  return `${userId.length}:${userId}:${identityKeyBase64.length}:${identityKeyBase64}`;
}

export function fingerprintIdentityKey(identityKeyBase64: string): string {
  if (!identityKeyBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(identityKeyBase64)) {
    throw new Error('A valid public identity key is required for verification.');
  }
  return sha256(`${VERIFICATION_VERSION}|identity|${identityKeyBase64}`);
}

export function fingerprintVerificationCode(code: string): string {
  if (!/^\\d{5}( \\d{5}){11}$/.test(code)) {
    throw new Error('The device verification code is invalid.');
  }
  return sha256(`${VERIFICATION_VERSION}|code|${code}`);
}

/**
 * Creates a symmetric, app-specific 60-digit comparison code from both
 * users' public Signal identity keys. This is not Signal's official
 * safety-number format; it is Folio Notes' own out-of-band verification code.
 */
export function createPeerVerificationCode(
  localUserId: string,
  localIdentityKeyBase64: string,
  peerUserId: string,
  peerIdentityKeyBase64: string
): string {
  if (localUserId === peerUserId) {
    throw new Error('Two different paired users are required for verification.');
  }
  const entries = [
    identityEntry(localUserId, localIdentityKeyBase64),
    identityEntry(peerUserId, peerIdentityKeyBase64),
  ].sort();
  const digest = QuickCrypto.createHash('sha256')
    .update(`${VERIFICATION_VERSION}|${entries[0]}|${entries[1]}`, 'utf8')
    .digest();

  const groups: string[] = [];
  for (let index = 0; index < 12; index += 1) {
    const value = digest.readUInt16BE(index * 2) % 100000;
    groups.push(String(value).padStart(5, '0'));
  }
  return groups.join(' ');
}
export interface PeerApprovalFingerprint {
  uid: string;
  peerUid: string;
  localIdentityKeyFingerprint: string;
  peerIdentityKeyFingerprint: string;
  verificationCodeFingerprint: string;
  approved: boolean;
}

export interface ExpectedPeerApprovalFingerprint {
  localUid: string;
  peerUid: string;
  localIdentityKeyFingerprint: string;
  peerIdentityKeyFingerprint: string;
  verificationCodeFingerprint: string;
}

/** Checks both account-owned approvals are reciprocal and refer to one code. */
export function areReciprocalPeerApprovalsValid(
  localApproval: PeerApprovalFingerprint | null | undefined,
  peerApproval: PeerApprovalFingerprint | null | undefined,
  expected: ExpectedPeerApprovalFingerprint
): boolean {
  if (!localApproval || !peerApproval) return false;
  return (
    localApproval.approved === true &&
    peerApproval.approved === true &&
    localApproval.uid === expected.localUid &&
    localApproval.peerUid === expected.peerUid &&
    peerApproval.uid === expected.peerUid &&
    peerApproval.peerUid === expected.localUid &&
    localApproval.localIdentityKeyFingerprint === expected.localIdentityKeyFingerprint &&
    localApproval.peerIdentityKeyFingerprint === expected.peerIdentityKeyFingerprint &&
    peerApproval.localIdentityKeyFingerprint === expected.peerIdentityKeyFingerprint &&
    peerApproval.peerIdentityKeyFingerprint === expected.localIdentityKeyFingerprint &&
    localApproval.verificationCodeFingerprint === expected.verificationCodeFingerprint &&
    peerApproval.verificationCodeFingerprint === expected.verificationCodeFingerprint
  );
}
