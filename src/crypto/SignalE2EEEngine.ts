import {
  PrivateKey,
  PublicKey,
  IdentityKeyPair,
  PreKeyBundle,
  PreKeyRecord,
  SignedPreKeyRecord,
  SessionBuilder,
  SessionCipher,
  ProtocolAddress,
  CiphertextMessage,
  Fingerprint,
} from '@signalapp/libsignal-client';
import { DecryptedMessageContent } from '../types';
import {
  PersistentIdentityKeyStore,
  PersistentPreKeyStore,
  PersistentSignedPreKeyStore,
  PersistentSessionStore,
  PersistentKyberPreKeyStore,
  PREKEY_POOL_START,
  PREKEY_POOL_SIZE,
} from './PersistentSignalStores';

export interface PublicPreKeyBundleDTO {
  userId: string;
  registrationId: number;
  deviceId: number;
  identityKeyBase64: string;
  signedPreKeyId: number;
  signedPreKeyPublicBase64: string;
  signedPreKeySignatureBase64: string;
  oneTimePreKeyId: number;
  oneTimePreKeyPublicBase64: string;
}

export class SignalE2EEEngine {
  private identityKeyPair!: IdentityKeyPair;
  private registrationId!: number;
  private localDeviceId = 1;

  private readonly sessionStore = new PersistentSessionStore();
  private readonly identityStore = new PersistentIdentityKeyStore();
  private readonly preKeyStore = new PersistentPreKeyStore();
  private readonly signedPreKeyStore = new PersistentSignedPreKeyStore();
  private readonly kyberPreKeyStore = new PersistentKyberPreKeyStore();
  private initialized = false;
  private initializationPromise: Promise<void> | null = null;

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (!this.initializationPromise) {
      this.initializationPromise = (async () => {
        await this.identityStore.initialize();
        this.identityKeyPair = this.identityStore.getIdentityKeyPair();
        this.registrationId = this.identityStore.getLocalRegistrationId();
        this.initialized = true;
      })();
    }
    await this.initializationPromise;
  }

  async initializeDeviceIdentity(userId: string): Promise<PublicPreKeyBundleDTO & { userId: string }> {
    await this.ensureInitialized();

    // Keep a small reserve of one-time prekeys on-device. The private records
    // never leave secure storage; only the selected public key is published.
    await this.ensureOneTimePreKeyPool();
    const availablePreKeyIds = await this.preKeyStore.listAvailablePreKeyIds();
    const oneTimePreKeyId = availablePreKeyIds[0];

    if (oneTimePreKeyId === undefined) {
      throw new Error('No one-time prekeys are available. Refusing to publish a reusable prekey.');
    }

    const preKeyRecord = await this.preKeyStore.loadPreKey(oneTimePreKeyId);
    const preKeyPublic = preKeyRecord.publicKey();

    const signedPreKeyId = 1;
    let signedPreKeyRecord: SignedPreKeyRecord;
    try {
      signedPreKeyRecord = await this.signedPreKeyStore.loadSignedPreKey(signedPreKeyId);
    } catch {
      const signedPreKeyPrivate = PrivateKey.generate();
      const signedPreKeyPublic = signedPreKeyPrivate.getPublicKey();
      const signature = this.identityKeyPair.privateKey.sign(signedPreKeyPublic.serialize());
      signedPreKeyRecord = SignedPreKeyRecord.new(
        signedPreKeyId,
        Date.now(),
        signedPreKeyPublic,
        signedPreKeyPrivate,
        signature
      );
      await this.signedPreKeyStore.saveSignedPreKey(signedPreKeyId, signedPreKeyRecord);
    }

    const signedPreKeyPublic = signedPreKeyRecord.publicKey();
    const signature = signedPreKeyRecord.signature();

    return {
      userId,
      registrationId: this.registrationId,
      deviceId: this.localDeviceId,
      identityKeyBase64: Buffer.from(this.identityKeyPair.publicKey.serialize()).toString('base64'),
      signedPreKeyId,
      signedPreKeyPublicBase64: Buffer.from(signedPreKeyPublic.serialize()).toString('base64'),
      signedPreKeySignatureBase64: Buffer.from(signature).toString('base64'),
      oneTimePreKeyId,
      oneTimePreKeyPublicBase64: Buffer.from(preKeyPublic.serialize()).toString('base64'),
    };
  }

  private async ensureOneTimePreKeyPool(): Promise<void> {
    const existing = await this.preKeyStore.listAvailablePreKeyIds();
    const missing = PREKEY_POOL_SIZE - existing.length;

    if (missing <= 0) return;

    const existingSet = new Set(existing);
    let created = 0;
    for (let id = PREKEY_POOL_START; id < PREKEY_POOL_START + PREKEY_POOL_SIZE && created < missing; id += 1) {
      if (existingSet.has(id)) continue;

      const privateKey = PrivateKey.generate();
      const record = PreKeyRecord.new(id, privateKey.getPublicKey(), privateKey);
      await this.preKeyStore.savePreKey(id, record);
      created += 1;
    }
  }

  async establishSessionWithPeer(peerBundle: PublicPreKeyBundleDTO): Promise<void> {

    await this.ensureInitialized();
    const peerAddress = ProtocolAddress.new(peerBundle.userId, peerBundle.deviceId);
    const identityKey = PublicKey.deserialize(Buffer.from(peerBundle.identityKeyBase64, 'base64'));
    const signedPreKey = PublicKey.deserialize(Buffer.from(peerBundle.signedPreKeyPublicBase64, 'base64'));
    const oneTimePreKey = PublicKey.deserialize(Buffer.from(peerBundle.oneTimePreKeyPublicBase64, 'base64'));
    const signature = Buffer.from(peerBundle.signedPreKeySignatureBase64, 'base64');

    if (!(await this.identityStore.isTrustedIdentity(peerAddress, identityKey))) {
      throw new Error('Peer identity changed. Compare safety numbers before accepting the new identity.');
    }

    const bundle = PreKeyBundle.new(
      peerBundle.registrationId,
      peerBundle.deviceId,
      peerBundle.oneTimePreKeyId,
      oneTimePreKey,
      peerBundle.signedPreKeyId,
      signedPreKey,
      signature,
      identityKey
    );

    await this.identityStore.saveIdentity(peerAddress, identityKey);

    // Reopening Folio Notes must restore the existing ratchet instead of
    // trying to establish a brand-new session from the same one-time prekey.
    // This is what makes app restarts transparent to the two users.
    if (await this.sessionStore.containsSession(peerAddress)) return;

    const builder = new SessionBuilder(
      this.sessionStore as any,
      this.preKeyStore as any,
      this.signedPreKeyStore as any,
      this.kyberPreKeyStore as any,
      this.identityStore as any,
      peerAddress
    );
    await builder.processPreKeyBundle(bundle);
  }

  async encryptMessage(
    recipientUserId: string,
    payload: DecryptedMessageContent
  ): Promise<{ ciphertextBase64: string; messageType: number }> {
    await this.ensureInitialized();
    const peerAddress = ProtocolAddress.new(recipientUserId, 1);
    const cipher = new SessionCipher(
      this.sessionStore as any,
      this.preKeyStore as any,
      this.signedPreKeyStore as any,
      this.kyberPreKeyStore as any,
      this.identityStore as any,
      peerAddress
    );

    const serialized = Buffer.from(JSON.stringify(payload), 'utf8');
    const encrypted: CiphertextMessage = await cipher.encrypt(serialized);
    return {
      ciphertextBase64: Buffer.from(encrypted.serialize()).toString('base64'),
      messageType: encrypted.type(),
    };
  }

  async decryptMessage(
    senderUserId: string,
    ciphertextBase64: string,
    messageType: number
  ): Promise<DecryptedMessageContent> {
    await this.ensureInitialized();
    const peerAddress = ProtocolAddress.new(senderUserId, 1);
    const cipher = new SessionCipher(
      this.sessionStore as any,
      this.preKeyStore as any,
      this.signedPreKeyStore as any,
      this.kyberPreKeyStore as any,
      this.identityStore as any,
      peerAddress
    );

    const rawBytes = Buffer.from(ciphertextBase64, 'base64');
    const decryptedBytes =
      messageType === 3
        ? await cipher.decryptPreKeyWhisperMessage(rawBytes)
        : await cipher.decryptWhisperMessage(rawBytes);

    return JSON.parse(Buffer.from(decryptedBytes).toString('utf8')) as DecryptedMessageContent;
  }

  generateSafetyNumber(localUserId: string, peerUserId: string, peerIdentityKeyBase64: string): string {
    if (!this.identityKeyPair) throw new Error('Signal identity has not been initialized.');
    const peerKey = PublicKey.deserialize(Buffer.from(peerIdentityKeyBase64, 'base64'));
    const fingerprint = Fingerprint.new(
      5200,
      1,
      Buffer.from(localUserId, 'utf8'),
      this.identityKeyPair.publicKey,
      Buffer.from(peerUserId, 'utf8'),
      peerKey
    );
    return fingerprint.displayableFingerprint().toString();
  }

  async revokePeerDevice(peerUserId: string, deviceId = 1): Promise<void> {
    await this.ensureInitialized();
    await this.sessionStore.deleteSession(ProtocolAddress.new(peerUserId, deviceId));
  }
}
