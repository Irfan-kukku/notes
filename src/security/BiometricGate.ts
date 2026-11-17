import ReactNativeBiometrics, { BiometryTypes } from 'react-native-biometrics';
import * as Keychain from 'react-native-keychain';
import QuickCrypto from 'react-native-quick-crypto';

const rnBiometrics = new ReactNativeBiometrics({ allowDeviceCredentials: false });
const VAULT_MASTER_KEY_SERVICE = 'com.folionotes.vault.masterkey';

const DEFAULT_TRIGGER_SHA256 = QuickCrypto.createHash('sha256')
  .update('irfuuu', 'utf8')
  .digest('hex');
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
export class BiometricGate {
  static matchesSecretTrigger(candidateInput: string, storedDigestHex = DEFAULT_TRIGGER_SHA256): boolean {
    const normalized = candidateInput.trim().toLowerCase();
    if (!normalized) return false;
    const candidateHash = QuickCrypto.createHash('sha256')
      .update(normalized, 'utf8')
      .digest();
    const expectedBuffer = Buffer.from(storedDigestHex, 'hex');
    if (candidateHash.length !== expectedBuffer.length) return false;
    return constantTimeEqual(candidateHash, expectedBuffer);
  }

  static async authenticateAndUnsealVaultKey(): Promise<Buffer | null> {
    try {
      const { available, biometryType } = await rnBiometrics.isSensorAvailable();
      if (!available || !biometryType) {
        return null;
      }

      const promptMessage =
        biometryType === BiometryTypes.FaceID
          ? 'Verify identity to open locked note'
          : 'Authenticate to open locked note';

      const { success } = await rnBiometrics.simplePrompt({
        promptMessage,
        cancelButtonText: 'Cancel',
      });

      if (!success) {
        return null;
      }

      const existingCredentials = await Keychain.getGenericPassword({
        service: VAULT_MASTER_KEY_SERVICE,
        authenticationPrompt: {
          title: 'Unlock Encrypted Storage',
        },
      });

      if (existingCredentials && existingCredentials.password) {
        return Buffer.from(existingCredentials.password, 'base64');
      }

      const newVaultKey = QuickCrypto.randomBytes(32);
      await Keychain.setGenericPassword('folio_vault_owner', newVaultKey.toString('base64'), {
        service: VAULT_MASTER_KEY_SERVICE,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
        securityLevel: Keychain.SECURITY_LEVEL.SECURE_HARDWARE,
      });

      return Buffer.from(newVaultKey);
    } catch {
      return null;
    }
  }
}
