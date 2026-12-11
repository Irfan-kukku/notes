import { createHash, timingSafeEqual } from 'node:crypto';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Secrets must contain at least 32 UTF-8 bytes (e.g. 32 random bytes in base64). */
export function validateRecoverySecret(configuredSecret: string, suppliedSecret: string): boolean {
  if (Buffer.byteLength(configuredSecret, 'utf8') < 32) {
    throw new Error('PAIRING_RECOVERY_SECRET must contain at least 32 bytes.');
  }
  if (!suppliedSecret || Buffer.byteLength(suppliedSecret, 'utf8') === 0) return false;
  return timingSafeEqual(digest(configuredSecret), digest(suppliedSecret));
}
