import firestore, { FirebaseFirestoreTypes } from '@react-native-firebase/firestore';
import { SignalE2EEEngine } from '../crypto/SignalE2EEEngine';
import { MediaCipher } from '../crypto/MediaCipher';
import { FirebaseClient } from './FirebaseClient';
import { DecryptedMessageContent, DeliveryStatus, SnapLifecycleState } from '../types';

export class MessagingService {
  constructor(
    private readonly roomId: string,
    private readonly signalEngine: SignalE2EEEngine
  ) {}

  async preparePrivatePairSession(): Promise<void> {
    await FirebaseClient.ensurePrivatePairRoom(this.roomId);
    if (!FirebaseClient.currentUserId) throw new Error('Authentication required.');

    // Both devices can enter the chat at nearly the same time. The peer may
    // therefore not have published its public pre-key bundle yet. Retry the
    // read for a short bounded window instead of failing the chat on a race.
    await this.publishLocalPreKeyBundle();

    const peerUid = await FirebaseClient.getPeerUid();
    let lastError: unknown;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        const bundle = await FirebaseClient.getPeerPreKeyBundle(this.roomId, peerUid);
        await this.signalEngine.establishSessionWithPeer(bundle);
        return;
      } catch (error) {
        lastError = error;
        if (attempt === 19) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Peer secure session is not ready yet.');
  }

  async publishLocalPreKeyBundle(): Promise<void> {
    const uid = FirebaseClient.currentUserId;
    if (!uid) throw new Error('Authentication required.');
    const bundle = await this.signalEngine.initializeDeviceIdentity(uid);
    await FirebaseClient.publishPreKeyBundle(this.roomId, bundle);
  }

  subscribeToEncryptedMessages(
    onMessage: (message: import('../types').ChatMessage) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = FirebaseClient.currentUserId;
    if (!uid) throw new Error('Authentication required.');
    return firestore()
      .collection(`conversations/${this.roomId}/messages`)
      .orderBy('createdAt', 'desc')
      .onSnapshot(
        async (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type !== 'added') continue;
            const data = change.doc.data();
            try {
              const content = await this.signalEngine.decryptMessage(
                data.senderId as string,
                data.ciphertext as string,
                Number(data.signalMessageType)
              );
              onMessage({
                id: change.doc.id,
                senderId: data.senderId as string,
                recipientId: data.recipientId as string,
                createdAt: data.createdAt?.toMillis?.() ?? content.sentAtClientTimestamp,
                deliveryStatus: (data.deliveryStatus ?? 'sent') as import('../types').DeliveryStatus,
                snapState: data.snapState ?? undefined,
                content,
                reactions: (data.encryptedReactions ?? {}) as Record<string, import('../types').ReactionIconId>,
              });
            } catch (error) {
              onError?.(error instanceof Error ? error : new Error(String(error)));
            }
          }
        },
        (error) => onError?.(error)
      );
  }

  async sendEncryptedPayload(
    recipientUid: string,
    content: DecryptedMessageContent
  ): Promise<string> {
    const senderId = FirebaseClient.currentUserId;
    if (!senderId) throw new Error('Authentication required.');
    const peerUid = await FirebaseClient.getPeerUid();
    if (recipientUid !== peerUid) throw new Error('Folio Notes only permits messages to the paired user.');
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
  ) {
    const encrypted = MediaCipher.encryptAttachmentBuffer(plaintextBuffer);
    const blobId = `blob_${Date.now()}`;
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
}
