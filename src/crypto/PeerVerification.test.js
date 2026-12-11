jest.mock('react-native-quick-crypto', () => require('crypto'));

const {
  areReciprocalPeerApprovalsValid,
  createPeerVerificationCode,
  fingerprintIdentityKey,
  fingerprintVerificationCode,
} = require('./PeerVerification');

describe('Folio Notes peer verification code', () => {
  const userA = 'paired-user-a';
  const userB = 'paired-user-b';
  const keyA = Buffer.from('public identity key A').toString('base64');
  const keyB = Buffer.from('public identity key B').toString('base64');

  it('produces the same code from either device perspective', () => {
    const fromA = createPeerVerificationCode(userA, keyA, userB, keyB);
    const fromB = createPeerVerificationCode(userB, keyB, userA, keyA);

    expect(fromA).toBe(fromB);
    expect(fromA).toMatch(/^\\d{5}( \\d{5}){11}$/);
  });

  it('changes when either paired identity key changes', () => {
    const original = createPeerVerificationCode(userA, keyA, userB, keyB);
    const changedPeer = createPeerVerificationCode(
      userA, keyA, userB, Buffer.from('replacement identity key').toString('base64')
    );
    const changedLocal = createPeerVerificationCode(
      userA, Buffer.from('new local identity key').toString('base64'), userB, keyB
    );

    expect(changedPeer).not.toBe(original);
    expect(changedLocal).not.toBe(original);
  });

  it('binds the code to the user IDs as well as the public keys', () => {
    const original = createPeerVerificationCode(userA, keyA, userB, keyB);
    const changedUid = createPeerVerificationCode('replacement-user', keyA, userB, keyB);
    expect(changedUid).not.toBe(original);
  });

  it('rejects identical users and malformed identity keys', () => {
    expect(() => createPeerVerificationCode(userA, keyA, userA, keyB)).toThrow();
    expect(() => createPeerVerificationCode(userA, 'not a key', userB, keyB)).toThrow();
  });

  it('requires reciprocal approval from each authenticated pair member for the exact same keys and code', () => {
    const code = createPeerVerificationCode(userA, keyA, userB, keyB);
    const local = {
      uid: userA,
      peerUid: userB,
      localIdentityKeyFingerprint: fingerprintIdentityKey(keyA),
      peerIdentityKeyFingerprint: fingerprintIdentityKey(keyB),
      verificationCodeFingerprint: fingerprintVerificationCode(code),
      approved: true,
    };
    const peer = {
      uid: userB,
      peerUid: userA,
      localIdentityKeyFingerprint: fingerprintIdentityKey(keyB),
      peerIdentityKeyFingerprint: fingerprintIdentityKey(keyA),
      verificationCodeFingerprint: fingerprintVerificationCode(code),
      approved: true,
    };
    const expected = {
      localUid: userA,
      peerUid: userB,
      localIdentityKeyFingerprint: local.localIdentityKeyFingerprint,
      peerIdentityKeyFingerprint: local.peerIdentityKeyFingerprint,
      verificationCodeFingerprint: local.verificationCodeFingerprint,
    };

    expect(areReciprocalPeerApprovalsValid(local, peer, expected)).toBe(true);
    expect(areReciprocalPeerApprovalsValid(local, null, expected)).toBe(false);
    expect(areReciprocalPeerApprovalsValid(local, { ...peer, approved: false }, expected)).toBe(false);
    expect(areReciprocalPeerApprovalsValid(local, { ...peer, peerUid: 'attacker' }, expected)).toBe(false);
    expect(areReciprocalPeerApprovalsValid(local, {
      ...peer,
      verificationCodeFingerprint: '0'.repeat(64),
    }, expected)).toBe(false);
  });

  it('creates stable SHA-256 fingerprints for keys and verification codes', () => {
    const code = createPeerVerificationCode(userA, keyA, userB, keyB);
    expect(fingerprintIdentityKey(keyA)).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintVerificationCode(code)).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintVerificationCode(code)).toBe(fingerprintVerificationCode(code));
  });
});
