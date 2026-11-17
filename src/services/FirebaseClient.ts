import auth from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';
import storage from '@react-native-firebase/storage';
import messaging from '@react-native-firebase/messaging';
import { StickmanPose } from '../types';
import { PublicPreKeyBundleDTO } from '../crypto/SignalE2EEEngine';

export class FirebaseClient {
  static get currentUserId(): string | null {
    return auth().currentUser?.uid ?? null;
  }

  static async signInPairMember(email: string, password: string): Promise<string> {
    const cred = await auth().signInWithEmailAndPassword(email, password);
    return cred.user.uid;
  }

  static async getPrivatePairConfig(): Promise<{ members: string[]; roomId: string }> {
    const uid = this.currentUserId;
    if (!uid) throw new Error('Authentication required.');
    const snap = await firestore().doc('privatePair/config').get();
    if (!snap.exists) throw new Error('Private pair is not configured.');
    const data = snap.data() as { members?: unknown; roomId?: unknown } | undefined;
    const members = Array.isArray(data?.members) ? data.members.filter((v): v is string => typeof v === 'string') : [];
    if (members.length !== 2 || !members.includes(uid) || typeof data?.roomId !== 'string' || !/^pair_[A-Za-z0-9_-]+$/.test(data.roomId)) {
      throw new Error('This account is not one of the two authorized Folio Notes users.');
    }
    return { members, roomId: data.roomId };
  }

  static async getPeerUid(): Promise<string> {
    const config = await this.getPrivatePairConfig();
    const uid = this.currentUserId!;
    const peer = config.members.find((member) => member !== uid);
    if (!peer) throw new Error('Private pair peer is unavailable.');
    return peer;
  }

  static async publishPreKeyBundle(roomId: string, bundle: PublicPreKeyBundleDTO): Promise<void> {
    const uid = this.currentUserId;
    if (!uid || uid !== bundle.userId) throw new Error('Cannot publish a pre-key bundle for another user.');
    await firestore().doc(`conversations/${roomId}/preKeyBundles/${uid}`).set({
      userId: bundle.userId,
      registrationId: bundle.registrationId,
      deviceId: bundle.deviceId,
      identityKeyBase64: bundle.identityKeyBase64,
      signedPreKeyId: bundle.signedPreKeyId,
      signedPreKeyPublicBase64: bundle.signedPreKeyPublicBase64,
      signedPreKeySignatureBase64: bundle.signedPreKeySignatureBase64,
      oneTimePreKeyId: bundle.oneTimePreKeyId,
      oneTimePreKeyPublicBase64: bundle.oneTimePreKeyPublicBase64,
      updatedAt: firestore.FieldValue.serverTimestamp(),
    });
  }

  static async getPeerPreKeyBundle(roomId: string, peerUid: string): Promise<PublicPreKeyBundleDTO> {
    const config = await this.getPrivatePairConfig();
    if (!config.members.includes(peerUid) || peerUid === this.currentUserId) throw new Error('Invalid private-pair peer.');
    const snap = await firestore().doc(`conversations/${roomId}/preKeyBundles/${peerUid}`).get();
    if (!snap.exists) throw new Error('Peer has not published a pre-key bundle yet.');
    return snap.data() as PublicPreKeyBundleDTO;
  }

  static async ensurePrivatePairRoom(roomId: string): Promise<void> {
    const config = await this.getPrivatePairConfig();
    const ref = firestore().doc(`conversations/${roomId}`);
    const snap = await ref.get();
    if (!snap.exists) {
      await ref.set({ participants: [...config.members], createdAt: firestore.FieldValue.serverTimestamp() });
      return;
    }
    const participants = (snap.data()?.participants ?? []) as string[];
    const expected = config.members;
    if (participants.length !== 2 || participants[0] !== expected[0] || participants[1] !== expected[1]) {
      throw new Error('Conversation is not the configured private pair.');
    }
  }


  static subscribeToPeerPresence(
    roomId: string,
    onPose: (pose: StickmanPose) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = this.currentUserId;
    if (!uid) throw new Error('Authentication required.');
    return firestore()
      .collection(`conversations/${roomId}/presence`)
          .where('pose', 'in', ['offline', 'idle', 'typing', 'selfie'])
      .onSnapshot(
        (snapshot) => {
          const peer = snapshot.docs.find((doc) => doc.id !== uid);
          const pose = peer?.data()?.pose;
          if (pose === 'offline' || pose === 'idle' || pose === 'typing' || pose === 'selfie') onPose(pose);
        },
        (error) => onError?.(error)
      );
  }
  static async updatePresencePose(roomId: string, pose: StickmanPose): Promise<void> {
    const uid = this.currentUserId;
    if (!uid) return;
    await firestore()
      .doc(`conversations/${roomId}/presence/${uid}`)
      .set(
        {
          pose,
          updatedAt: firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  }

  static async uploadEncryptedMediaBlob(
    roomId: string,
    blobId: string,
    encryptedBase64: string
  ): Promise<string> {
    const path = `encrypted_media/${roomId}/${blobId}.bin`;
    const ref = storage().ref(path);
    await ref.putString(encryptedBase64, 'base64', {
      contentType: 'application/octet-stream',
    });
    return path;
  }

  static async registerCoalescedPushToken(roomId: string): Promise<void> {
    const uid = this.currentUserId;
    if (!uid) return;
    const fcmToken = await messaging().getToken();
    await firestore()
      .doc(`conversations/${roomId}/tokens/${uid}`)
      .set({ fcmToken, updatedAt: firestore.FieldValue.serverTimestamp() });
  }
}
