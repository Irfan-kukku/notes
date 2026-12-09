import { MMKV } from 'react-native-mmkv';
import QuickCrypto from 'react-native-quick-crypto';
import { ChatMessage } from '../types';

const MAX_CACHED_MESSAGES = 500;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypted local store for already-decrypted chat history.
 *
 * Signal messages can be decrypted only once, so after a restart the Firestore
 * ciphertext can no longer be reopened. This cache keeps the decrypted history
 * on the device, encrypted with AES-256-GCM under a key derived from the
 * biometric vault key and the room id. The key is held in memory only and is
 * never written to disk, logs, or Firestore.
 */
export class MessageCache {
  private readonly storage: MMKV;
  private readonly cacheKey: string;
  private readonly aesKey: Buffer;

  constructor(vaultMasterKey: Buffer, roomId: string) {
    this.storage = new MMKV({ id: 'folio-message-history-store' });
    const roomSuffix = Buffer.from(`::${roomId}`, 'utf8');
    this.aesKey = QuickCrypto.createHash('sha256')
      .update(vaultMasterKey as unknown as ArrayBuffer)
      .update(roomSuffix as unknown as ArrayBuffer)
      .digest() as unknown as Buffer;
    this.cacheKey = `history_${roomId}`;
  }

  private static secureRandomBytes(length: number): Buffer {
    const cryptoObject = (globalThis as unknown as { crypto?: Crypto }).crypto;
    const getRandomValues = cryptoObject?.getRandomValues;
    if (typeof getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable for the message cache.');
    }
    const bytes = new Uint8Array(length);
    getRandomValues.call(cryptoObject, bytes);
    return Buffer.from(bytes);
  }

  private encrypt(plaintext: string): string {
    const iv = MessageCache.secureRandomBytes(IV_BYTES);
    const cipher = QuickCrypto.createCipheriv(
      'aes-256-gcm',
      this.aesKey as unknown as Buffer,
      iv as unknown as Buffer
    );
    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(plaintext, 'utf8')) as unknown as Buffer,
      cipher.final() as unknown as Buffer,
    ]);
    const authTag = cipher.getAuthTag() as unknown as Buffer;
    return Buffer.concat([iv, authTag, encrypted]).toString('base64');
  }

  private decrypt(payload: string): string | null {
    try {
      const raw = Buffer.from(payload, 'base64');
      if (raw.length < IV_BYTES + TAG_BYTES) return null;
      const iv = raw.subarray(0, IV_BYTES);
      const authTag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
      const ciphertext = raw.subarray(IV_BYTES + TAG_BYTES);
      const decipher = QuickCrypto.createDecipheriv(
        'aes-256-gcm',
        this.aesKey as unknown as Buffer,
        iv as unknown as Buffer
      );
      decipher.setAuthTag(authTag as unknown as Buffer);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext) as unknown as Buffer,
        decipher.final() as unknown as Buffer,
      ]);
      return decrypted.toString('utf8');
    } catch {
      // Wrong key or tampered data fails closed: returns no history, never crashes.
      return null;
    }
  }

  /** Returns cached history newest-first, or an empty list if none or undecryptable. */
  load(): ChatMessage[] {
    const stored = this.storage.getString(this.cacheKey);
    if (!stored) return [];
    const json = this.decrypt(stored);
    if (!json) return [];
    try {
      const parsed = JSON.parse(json) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed as ChatMessage[];
    } catch {
      return [];
    }
  }

  /** Stores history de-duplicated by id, newest-first, bounded to the last N messages. */
  save(messages: ChatMessage[]): void {
    const deduped = new Map<string, ChatMessage>();
    for (const message of messages) deduped.set(message.id, message);
    const ordered = Array.from(deduped.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_CACHED_MESSAGES);
    this.storage.set(this.cacheKey, this.encrypt(JSON.stringify(ordered)));
  }

  clear(): void {
    this.storage.delete(this.cacheKey);
  }
}
