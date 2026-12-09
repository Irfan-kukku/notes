import '../polyfills';
import { MMKV } from 'react-native-mmkv';
import QuickCrypto from 'react-native-quick-crypto';
import { ChatMessage } from '../types';

const MAX_CACHED_MESSAGES = 500;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypted local store for already-decrypted chat history.
 * Only ciphertext is persisted. The AES key is derived from the unlocked
 * vault key and room ID, and remains in memory for this instance only.
 */
export class MessageCache {
  private readonly storage: MMKV;
  private readonly cacheKey: string;
  private readonly aesKey: Buffer;
  private cacheWritable = true;

  constructor(vaultMasterKey: Buffer, roomId: string) {
    if (!vaultMasterKey || vaultMasterKey.length === 0) {
      throw new Error('The vault must be unlocked before opening message history.');
    }
    if (!roomId.trim()) {
      throw new Error('A valid conversation room is required for message history.');
    }

    this.storage = new MMKV({ id: 'folio-message-history-store' });
    this.aesKey = QuickCrypto.createHash('sha256')
      .update(Buffer.from('folio-notes-message-cache-v1:', 'utf8'))
      .update(vaultMasterKey)
      .update(Buffer.from(roomId, 'utf8'))
      .digest() as unknown as Buffer;
    this.cacheKey = `history_${roomId}`;
  }

  private encrypt(plaintext: string): string {
    const iv = QuickCrypto.randomBytes(IV_BYTES) as unknown as Buffer;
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
      return null;
    }
  }

  /** Returns cached history newest-first, or an empty list if none is available. */
  load(): ChatMessage[] {
    const stored = this.storage.getString(this.cacheKey);
    if (!stored) return [];

    const json = this.decrypt(stored);
    if (json === null) {
      // Do not overwrite history encrypted under a different vault key.
      this.cacheWritable = false;
      return [];
    }

    try {
      const parsed: unknown = JSON.parse(json);
      if (!Array.isArray(parsed)) {
        this.cacheWritable = false;
        return [];
      }
      return parsed.filter((item): item is ChatMessage =>
        Boolean(
          item &&
          typeof item === 'object' &&
          typeof (item as ChatMessage).id === 'string' &&
          typeof (item as ChatMessage).senderId === 'string' &&
          typeof (item as ChatMessage).recipientId === 'string' &&
          typeof (item as ChatMessage).createdAt === 'number' &&
          (item as ChatMessage).content &&
          typeof (item as ChatMessage).content === 'object'
        )
      );
    } catch {
      this.cacheWritable = false;
      return [];
    }
  }

  /** Stores history de-duplicated by id, newest-first, bounded to the last N. */
  save(messages: ChatMessage[]): void {
    if (!this.cacheWritable) return;

    const deduped = new Map<string, ChatMessage>();
    for (const message of messages) deduped.set(message.id, message);
    const ordered = Array.from(deduped.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_CACHED_MESSAGES);

    this.storage.set(this.cacheKey, this.encrypt(JSON.stringify(ordered)));
  }

  clear(): void {
    this.storage.delete(this.cacheKey);
    this.cacheWritable = true;
  }
}
