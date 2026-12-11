import firestore from '@react-native-firebase/firestore';
import RNFS from 'react-native-fs';
import { SignalE2EEEngine } from '../crypto/SignalE2EEEngine';
import { MediaCipher } from '../crypto/MediaCipher';
import { DeviceVerificationApproval, FirebaseClient } from './FirebaseClient';
import {
  fingerprintIdentityKey,
  fingerprintVerificationCode,
} from '../crypto/PeerVerification';
import { DecryptedMessageContent, DeliveryStatus, EncryptedMediaDescriptor, SnapEvent, SnapEventType, SnapLifecycleState } from '../types';

export interface PeerVerificationInfo {
  localUid: string;
  peerUid: string;
  peerIdentityKeyBase64: string;
  verificationCode: string;
  approval: Omit<DeviceVerificationApproval, 'approved'>;
}

export class MessagingService {
  private localBundlePublished: Promise<void> | null = null;
  private sessionReadyPromise: Promise<void> | null = null;
  private decryptChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly roomId: string,
    private readonly signalEngine: SignalE2EEEngine
  ) {}

  /**
   * Ensures the room exists and publishes this device's public pre-key bundle.
   * It deliberately does not wait for the peer's bundle or Signal session.
   */
  async prepareRoomAndPublishBundle(): Promise<void> {
    await FirebaseClient.ensurePrivatePairRoom(this.roomId);
    if (!FirebaseClient.currentUserId) throw new Error('Authentication required.');
    await this.publishLocalPreKeyBundle();
  }

  async publishLocalPreKeyBundle(): Promise<void> {
    if (!this.localBundlePublished) {
      this.localBundlePublished = (async () => {
        const uid = FirebaseClient.currentUserId;
        if (!uid) throw new Error('Authentication required.');
        const bundle = await this.signalEngine.initializeDeviceIdentity(uid);
        await FirebaseClient.publishPreKeyBundle(this.roomId, bundle);
      })().catch((error) => {
        this.localBundlePublished = null;
        throw error;
      });
    }
    return this.localBundlePublished;
  }

  async getPeerVerificationInfo(): Promise<PeerVerificationInfo> {
    await this.publishLocalPreKeyBundle();
    const localUid = FirebaseClient.currentUserId;
    if (!localUid) throw new Error('Authentication required.');
    const peerUid = await FirebaseClient.getPeerUid();
    const localBundle = await this.signalEngine.initializeDeviceIdentity(localUid);
    let peerBundle: Awaited<ReturnType<typeof FirebaseClient.getPeerPreKeyBundle>> | null = null;
    let lastError: unknown;

    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        peerBundle = await FirebaseClient.getPeerPreKeyBundle(this.roomId, peerUid);
        break;
      } catch (error) {
        lastError = error;
        if (attempt < 39) await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    if (!peerBundle) {
      throw lastError instanceof Error
        ? lastError
        : new Error('The other paired device has not published its identity yet.');
    }

    const verificationCode = this.signalEngine.generateSafetyNumber(
      localUid,
      peerUid,
      peerBundle.identityKeyBase64
    );
    return {
      localUid,
      peerUid,
      peerIdentityKeyBase64: peerBundle.identityKeyBase64,
      verificationCode,
      approval: {
        uid: localUid,
        peerUid,
        localIdentityKeyFingerprint: fingerprintIdentityKey(localBundle.identityKeyBase64),
        peerIdentityKeyFingerprint: fingerprintIdentityKey(peerBundle.identityKeyBase64),
        verificationCodeFingerprint: fingerprintVerificationCode(verificationCode),
      },
    };
  }

  async activatePeerVerification(info: PeerVerificationInfo): Promise<boolean> {
    const [localApproval, peerApproval] = await Promise.all([
      FirebaseClient.getDeviceVerificationApproval(this.roomId, info.localUid),
      FirebaseClient.getDeviceVerificationApproval(this.roomId, info.peerUid),
    ]);
    if (!localApproval || !peerApproval) return false;

    const reciprocalApprovalsMatch =
      localApproval.approved === true &&
      peerApproval.approved === true &&
      localApproval.uid === info.localUid &&
      localApproval.peerUid === info.peerUid &&
      peerApproval.uid === info.peerUid &&
      peerApproval.peerUid === info.localUid &&
      localApproval.localIdentityKeyFingerprint === info.approval.localIdentityKeyFingerprint &&
      localApproval.peerIdentityKeyFingerprint === info.approval.peerIdentityKeyFingerprint &&
      peerApproval.localIdentityKeyFingerprint === info.approval.peerIdentityKeyFingerprint &&
      peerApproval.peerIdentityKeyFingerprint === info.approval.localIdentityKeyFingerprint &&
      localApproval.verificationCodeFingerprint === info.approval.verificationCodeFingerprint &&
      peerApproval.verificationCodeFingerprint === info.approval.verificationCodeFingerprint;

    if (!reciprocalApprovalsMatch) return false;

    // Trust only the exact public key that both devices approved. This adds a
    // separate trust record; it does not remove or replace any older session.
    await this.signalEngine.approvePeerIdentity(info.peerUid, info.peerIdentityKeyBase64);
    return true;
  }

  async approvePeerVerification(info: PeerVerificationInfo): Promise<boolean> {
    await FirebaseClient.saveDeviceVerificationApproval(this.roomId, {
      ...info.approval,
      approved: true,
    });
    return this.activatePeerVerification(info);
  }

  subscribeForPeerVerification(
    info: PeerVerificationInfo,
    onVerified: () => void,
    onError?: (error: Error) => void
  ): () => void {
    return FirebaseClient.subscribeToDeviceVerificationApproval(
      this.roomId,
      info.peerUid,
      () => {
        void this.activatePeerVerification(info)
          .then((verified) => {
            if (verified) onVerified();
          })
          .catch((error) => onError?.(error instanceof Error ? error : new Error(String(error))));
      },
      onError
    );
  }

  resetOutgoingSessionReadiness(): void {
    // A recovery rebind changes the peer UID. Forget only the in-memory
    // readiness promise; keep every persisted Signal session and identity.
    this.sessionReadyPromise = null;
  }

  /**
   * Builds the outgoing Signal session in the background. The chat listener
   * does not wait for this; only an outgoing send waits for session readiness.
   */
  ensureOutgoingSessionReady(): Promise<void> {
    if (!this.sessionReadyPromise) {
      this.sessionReadyPromise = (async () => {
        try {
          await this.publishLocalPreKeyBundle();
          const peerUid = await FirebaseClient.getPeerUid();
          let lastError: unknown;

          for (let attempt = 0; attempt < 40; attempt += 1) {
            try {
              const bundle = await FirebaseClient.getPeerPreKeyBundle(this.roomId, peerUid);
              await this.signalEngine.establishSessionWithPeer(bundle);
              return;
            } catch (error) {
              // Identity approval is a user action, not a transient network
              // failure. Fail immediately instead of retrying for two minutes.
              if (
                error instanceof Error &&
                /has not been approved|Messaging is locked|Peer identity changed/i.test(error.message)
              ) {
                throw error;
              }
              lastError = error;
              if (attempt === 39) break;
              await new Promise((resolve) => setTimeout(resolve, 3000));
            }
          }

          throw lastError instanceof Error
            ? lastError
            : new Error('Peer secure session is not ready yet.');
        } catch (error) {
          this.sessionReadyPromise = null;
          throw error;
        }
      })();
    }
    return this.sessionReadyPromise;
  }

  subscribeToEncryptedMessages(
    onMessage: (message: import('../types').ChatMessage) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = FirebaseClient.currentUserId;
    if (!uid) throw new Error('Authentication required.');

    return firestore()
      .collection(`conversations/${this.roomId}/messages`)
      .orderBy('createdAt', 'asc')
      .onSnapshot(
        (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type !== 'added') continue;
            const data = change.doc.data();
            if (data.senderId === uid) continue;
            const docId = change.doc.id;

            // Signal's ratchet is stateful: never decrypt two messages concurrently.
            this.decryptChain = this.decryptChain
              .then(async () => {
                const content = await this.signalEngine.decryptMessage(
                  data.senderId as string,
                  data.ciphertext as string,
                  Number(data.signalMessageType)
                );
                onMessage({
                  id: docId,
                  senderId: data.senderId as string,
                  recipientId: data.recipientId as string,
                  createdAt: data.createdAt?.toMillis?.() ?? content.sentAtClientTimestamp,
                  deliveryStatus: (data.deliveryStatus ?? 'sent') as import('../types').DeliveryStatus,
                  snapState: data.snapState ?? undefined,
                  snapEvents: [],
                  content,
                  reactions: (data.encryptedReactions ?? {}) as Record<string, import('../types').ReactionIconId>,
                });
              })
              .catch((error) => {
                // A failed historical replay is skipped; encrypted local history
                // is the source for messages that were already decrypted earlier.
                console.warn('Skipped undecryptable message', docId, error);
              });
          }
        },
        (error) => onError?.(error)
      );
  }

  subscribeToSnapEvents(
    messageId: string,
    onEvents: (events: SnapEvent[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!FirebaseClient.currentUserId) throw new Error('Authentication required.');
    return firestore()
      .collection(`conversations/${this.roomId}/messages/${messageId}/snapEvents`)
      .orderBy('createdAt', 'asc')
      .onSnapshot(
        (snapshot) => {
          const events: SnapEvent[] = snapshot.docs.flatMap((doc) => {
            const data = doc.data();
            const type = data.type as SnapEventType;
            if (!['opened', 'replayed', 'saved', 'screenshot'].includes(type)) return [];
            return [{
              id: doc.id,
              type,
              actorId: String(data.actorId ?? ''),
              createdAt: data.createdAt?.toMillis?.() ?? Date.now(),
            }];
          });
          onEvents(events);
        },
        (error) => onError?.(error)
      );
  }

  /**
   * Atomically changes an unopened Snap to opened and writes its immutable receipt.
   * Firestore rules require the parent update and opened receipt to happen together.
   */
  async openSnap(messageId: string): Promise<boolean> {
    const uid = FirebaseClient.currentUserId;
    if (!uid) throw new Error('Authentication required.');
    const messageRef = firestore().doc(`conversations/${this.roomId}/messages/${messageId}`);
    const openedRef = messageRef.collection('snapEvents').doc('opened');

    return firestore().runTransaction(async (transaction) => {
      const messageSnapshot = await transaction.get(messageRef);
      const openedSnapshot = await transaction.get(openedRef);
      if (!messageSnapshot.exists) throw new Error('Snap no longer exists.');
      const data = messageSnapshot.data();
      if (data?.recipientId !== uid) throw new Error('Only the recipient can open this Snap.');
      if (data?.snapState !== 'unopened' || openedSnapshot.exists) return false;

      transaction.update(messageRef, {
        snapState: 'opened',
        snapOpenedAt: firestore.FieldValue.serverTimestamp(),
      });
      transaction.set(openedRef, {
        type: 'opened',
        actorId: uid,
        createdAt: firestore.FieldValue.serverTimestamp(),
      });
      return true;
    });
  }

  /**
   * Writes an immutable, recipient-authored receipt for replay, save, or screenshot.
   * A Snap can be replayed and saved at most once; screenshot events can repeat.
   */
  async recordSnapEvent(
    messageId: string,
    type: Exclude<SnapEventType, 'opened'>
  ): Promise<boolean> {
    const uid = FirebaseClient.currentUserId;
    if (!uid) throw new Error('Authentication required.');

    const messageRef = firestore().doc(`conversations/${this.roomId}/messages/${messageId}`);
    const openedRef = messageRef.collection('snapEvents').doc('opened');
    const eventId = type === 'screenshot'
      ? `screenshot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
      : type;
    const eventRef = messageRef.collection('snapEvents').doc(eventId);

    return firestore().runTransaction(async (transaction) => {
      const messageSnapshot = await transaction.get(messageRef);
      const openedSnapshot = await transaction.get(openedRef);
      const existingEvent = type === 'screenshot' ? null : await transaction.get(eventRef);
      if (!messageSnapshot.exists) throw new Error('Snap no longer exists.');
      const data = messageSnapshot.data();
      if (data?.recipientId !== uid) throw new Error('Only the recipient can report this Snap event.');
      if (data?.snapState !== 'opened' || !openedSnapshot.exists) return false;
      if (existingEvent?.exists) return false;

      transaction.set(eventRef, {
        type,
        actorId: uid,
        createdAt: firestore.FieldValue.serverTimestamp(),
      });
      return true;
    });
  }

  async sendEncryptedPayload(
    recipientUid: string,
    content: DecryptedMessageContent
  ): Promise<string> {
    const senderId = FirebaseClient.currentUserId;
    if (!senderId) throw new Error('Authentication required.');
    const peerUid = await FirebaseClient.getPeerUid();
    if (recipientUid !== peerUid) throw new Error('Folio Notes only permits messages to the paired user.');
    // Sending waits for the peer session; incoming subscription never does.
    await this.ensureOutgoingSessionReady();

    const { ciphertextBase64, messageType } = await this.signalEngine.encryptMessage(
      recipientUid,
      content
    );

    const docRef = await firestore()
      .collection(`conversations/${this.roomId}/messages`)
      .add({
        senderId,
        recipientId: recipientUid,
        ciphertext: ciphertextBase64,
        signalMessageType: messageType,
        deliveryStatus: 'sent' as DeliveryStatus,
        snapState: content.kind === 'snap' ? ('unopened' as SnapLifecycleState) : null,
        encryptedReactions: {},
        createdAt: firestore.FieldValue.serverTimestamp(),
      });

    return docRef.id;
  }

  async uploadAndCreateEncryptedAttachmentDescriptor(
    plaintextBuffer: Buffer,
    mimeType: string,
    fileName?: string
  ): Promise<EncryptedMediaDescriptor> {
    const maxBytes = 8 * 1024 * 1024;
    if (plaintextBuffer.length === 0 || plaintextBuffer.length > maxBytes) {
      throw new Error('Snaps must be between 1 byte and 8 MB.');
    }
    const encrypted = MediaCipher.encryptAttachmentBuffer(plaintextBuffer);
    const blobId = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const storagePath = await FirebaseClient.uploadEncryptedMediaBlob(
      this.roomId,
      blobId,
      encrypted.encryptedPayloadBuffer.toString('base64')
    );

    return {
      storagePath,
      cipherKeyBase64: encrypted.cipherKeyBase64,
      ivBase64: encrypted.ivBase64,
      hmacBase64: encrypted.hmacBase64,
      mimeType,
      fileName,
      byteSize: plaintextBuffer.length,
    };
  }

  /**
   * Downloads only ciphertext from the private Firestore attachment transport,
   * verifies/decrypts it locally, and writes it to the app cache for one-view use.
   */
  async downloadAndDecryptSnapAttachment(
    messageId: string,
    media: NonNullable<DecryptedMessageContent['media']>
  ): Promise<string> {
    if (!media.cipherKeyBase64 || !media.ivBase64 || !media.hmacBase64) {
      throw new Error('This Snap does not contain a valid encryption descriptor.');
    }
    const encryptedBase64 = await FirebaseClient.downloadEncryptedMediaBlob(
      this.roomId,
      media.storagePath
    );
    const encryptedBytes = Buffer.from(encryptedBase64, 'base64');
    const plaintext = MediaCipher.decryptAttachmentBuffer(
      encryptedBytes,
      media.cipherKeyBase64,
      media.ivBase64,
      media.hmacBase64
    );
    if (plaintext.length !== media.byteSize) {
      throw new Error('The Snap failed its integrity check.');
    }

    const extension = media.snapMediaType === 'video'
      ? media.mimeType === 'video/quicktime' ? 'mov' : 'mp4'
      : media.mimeType === 'image/png'
      ? 'png'
      : 'jpg';
    const safeMessageId = messageId.replace(/[^A-Za-z0-9_-]/g, '');
    const localPath = `${RNFS.CachesDirectoryPath}/folio-snap-${safeMessageId}.${extension}`;
    if (await RNFS.exists(localPath)) await RNFS.unlink(localPath);
    await RNFS.writeFile(localPath, plaintext.toString('base64'), 'base64');
    return `file://${localPath}`;
  }

  async deleteSnapAttachment(storagePath: string): Promise<void> {
    await FirebaseClient.deleteEncryptedMediaBlob(this.roomId, storagePath);
  }

  async cleanupExpiredSnapAttachments(): Promise<void> {
    await FirebaseClient.cleanupExpiredMediaAttachments(this.roomId);
  }
}
