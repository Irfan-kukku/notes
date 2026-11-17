import functions from '@react-native-firebase/functions';
import auth from '@react-native-firebase/auth';

export interface PairingCreated {
  pairingId: string;
  code: string;
  roomId: string;
  status: 'waiting';
}

export interface PairingStatus {
  status: 'waiting' | 'paired' | 'expired';
  roomId?: string;
  peerUid?: string;
}

export class PairingService {
  static async ensureAnonymousAuth(): Promise<string> {
    const existing = auth().currentUser;
    if (existing) return existing.uid;
    const credential = await auth().signInAnonymously();
    return credential.user.uid;
  }

  static async createPairing(): Promise<PairingCreated> {
    await this.ensureAnonymousAuth();
    const callable = functions().httpsCallable('createPairing');
    const result = await callable({});
    return result.data as PairingCreated;
  }

  static async joinPairing(code: string): Promise<{ roomId: string; peerUid: string }> {
    const normalized = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(normalized)) {
      throw new Error('Enter the complete 8-character pairing code.');
    }
    await this.ensureAnonymousAuth();
    const callable = functions().httpsCallable('joinPairing');
    const result = await callable({ code: normalized });
    return result.data as { roomId: string; peerUid: string };
  }

  static async getPairingStatus(pairingId: string): Promise<PairingStatus> {
    await this.ensureAnonymousAuth();
    const callable = functions().httpsCallable('getPairingStatus');
    const result = await callable({ pairingId });
    return result.data as PairingStatus;
  }
}
