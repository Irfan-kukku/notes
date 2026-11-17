import * as Keychain from 'react-native-keychain';
import {
  IdentityKeyPair,
  PublicKey,
  ProtocolAddress,
  PreKeyRecord,
  SignedPreKeyRecord,
  SessionRecord,
  KyberPreKeyRecord,
  InMemorySessionStore,
  InMemoryPreKeyStore,
  InMemorySignedPreKeyStore,
  InMemoryKyberPreKeyStore,
} from '@signalapp/libsignal-client';

const SERVICE_PREFIX = 'com.folionotes.signal.';
const PREKEY_POOL_START = 101;
const PREKEY_POOL_SIZE = 20;
const DEVICE_STATE_VERSION = 'v2';

function preKeyService(id: number): string {
  return `${SERVICE_PREFIX}prekey.${id}`;
}

function addressKey(address: ProtocolAddress): string {
  return `${address.name()}.${address.deviceId()}`;
}

async function read(service: string): Promise<string | null> {
  const result = await Keychain.getGenericPassword({ service });
  return result && typeof result.password === 'string' ? result.password : null;
}

async function write(service: string, value: string): Promise<void> {
  await Keychain.setGenericPassword('folio-signal', value, {
    service,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    securityLevel: Keychain.SECURITY_LEVEL.SECURE_HARDWARE,
  });
}

async function remove(service: string): Promise<void> {
  await Keychain.resetGenericPassword({ service });
}

function encode(bytes: Buffer | Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function decode(value: string): Buffer {
  return Buffer.from(value, 'base64');
}

export { PREKEY_POOL_START, PREKEY_POOL_SIZE, DEVICE_STATE_VERSION };

export class PersistentIdentityKeyStore {
  private localIdentity!: IdentityKeyPair;
  private registrationId!: number;
  private readonly remoteMemory = new Map<string, PublicKey>();

  async initialize(): Promise<void> {
    const savedIdentity = await read(`${SERVICE_PREFIX}identity`);
    const savedRegistration = await read(`${SERVICE_PREFIX}registration-id`);

    if (savedIdentity && savedRegistration) {
      this.localIdentity = IdentityKeyPair.deserialize(decode(savedIdentity));
      this.registrationId = Number(savedRegistration);
      return;
    }

    this.localIdentity = IdentityKeyPair.generate();
    this.registrationId = Math.floor(1000 + Math.random() * 9000);
    await write(`${SERVICE_PREFIX}identity`, encode(this.localIdentity.serialize()));
    await write(`${SERVICE_PREFIX}registration-id`, String(this.registrationId));
  }

  getIdentityKeyPair(): IdentityKeyPair {
    return this.localIdentity;
  }

  getLocalRegistrationId(): number {
    return this.registrationId;
  }

  async saveIdentity(address: ProtocolAddress, identityKey: PublicKey): Promise<boolean> {
    const key = addressKey(address);
    const service = `${SERVICE_PREFIX}remote.${key}`;
    const existing = this.remoteMemory.get(key) ?? await this.loadRemoteIdentity(service);

    if (existing) {
      const unchanged = Buffer.from(existing.serialize()).equals(Buffer.from(identityKey.serialize()));
      if (!unchanged) {
        throw new Error(`Remote identity changed for ${key}; require safety-number re-verification.`);
      }
      return false;
    }

    this.remoteMemory.set(key, identityKey);
    await write(service, encode(identityKey.serialize()));
    return true;
  }

  async isTrustedIdentity(address: ProtocolAddress, identityKey: PublicKey): Promise<boolean> {
    const key = addressKey(address);
    const existing = this.remoteMemory.get(key) ?? await this.loadRemoteIdentity(`${SERVICE_PREFIX}remote.${key}`);
    if (!existing) return true;
    return Buffer.from(existing.serialize()).equals(Buffer.from(identityKey.serialize()));
  }

  async getIdentity(address: ProtocolAddress): Promise<PublicKey | undefined> {
    const key = addressKey(address);
    return this.remoteMemory.get(key) ?? await this.loadRemoteIdentity(`${SERVICE_PREFIX}remote.${key}`) ?? undefined;
  }

  private async loadRemoteIdentity(service: string): Promise<PublicKey | null> {
    const saved = await read(service);
    if (!saved) return null;
    const key = PublicKey.deserialize(decode(saved));
    this.remoteMemory.set(service.replace(`${SERVICE_PREFIX}remote.`, ''), key);
    return key;
  }
}

export class PersistentPreKeyStore {
  private readonly memory = new InMemoryPreKeyStore();

  async loadPreKey(id: number): Promise<PreKeyRecord> {
    const saved = await read(preKeyService(id));
    if (saved) {
      const record = PreKeyRecord.deserialize(decode(saved));
      await this.memory.savePreKey(id, record);
      return record;
    }
    return this.memory.loadPreKey(id);
  }

  async savePreKey(id: number, record: PreKeyRecord): Promise<void> {
    await this.memory.savePreKey(id, record);
    await write(preKeyService(id), encode(record.serialize()));
  }

  async removePreKey(id: number): Promise<void> {
    await this.memory.removePreKey(id);
    await remove(preKeyService(id));
  }

  async containsPreKey(id: number): Promise<boolean> {
    return (await read(preKeyService(id))) !== null;
  }

  async listAvailablePreKeyIds(): Promise<number[]> {
    const ids: number[] = [];
    for (let id = PREKEY_POOL_START; id < PREKEY_POOL_START + PREKEY_POOL_SIZE; id += 1) {
      if (await this.containsPreKey(id)) ids.push(id);
    }
    return ids;
  }
}

export class PersistentSignedPreKeyStore {
  private readonly memory = new InMemorySignedPreKeyStore();

  async loadSignedPreKey(id: number): Promise<SignedPreKeyRecord> {
    const saved = await read(`${SERVICE_PREFIX}signed-prekey.${id}`);
    if (saved) {
      const record = SignedPreKeyRecord.deserialize(decode(saved));
      await this.memory.saveSignedPreKey(id, record);
      return record;
    }
    return this.memory.loadSignedPreKey(id);
  }

  async saveSignedPreKey(id: number, record: SignedPreKeyRecord): Promise<void> {
    await this.memory.saveSignedPreKey(id, record);
    await write(`${SERVICE_PREFIX}signed-prekey.${id}`, encode(record.serialize()));
  }

  async removeSignedPreKey(id: number): Promise<void> {
    await this.memory.removeSignedPreKey(id);
    await remove(`${SERVICE_PREFIX}signed-prekey.${id}`);
  }

  async containsSignedPreKey(id: number): Promise<boolean> {
    return (await read(`${SERVICE_PREFIX}signed-prekey.${id}`)) !== null;
  }

  async loadSignedPreKeys(): Promise<SignedPreKeyRecord[]> {
    const records: SignedPreKeyRecord[] = [];
    for (const id of [1]) {
      if (await this.containsSignedPreKey(id)) records.push(await this.loadSignedPreKey(id));
    }
    return records;
  }
}

export class PersistentSessionStore {
  private readonly memory = new InMemorySessionStore();

  async loadSession(address: ProtocolAddress): Promise<SessionRecord> {
    const service = `${SERVICE_PREFIX}session.${addressKey(address)}`;
    const saved = await read(service);
    if (saved) return SessionRecord.deserialize(decode(saved));
    return this.memory.loadSession(address);
  }

  async loadExistingSessions(addresses: ProtocolAddress[]): Promise<SessionRecord[]> {
    return Promise.all(addresses.map((address) => this.loadSession(address)));
  }

  async storeSession(address: ProtocolAddress, record: SessionRecord): Promise<void> {
    await this.memory.storeSession(address, record);
    await write(`${SERVICE_PREFIX}session.${addressKey(address)}`, encode(record.serialize()));
  }

  async containsSession(address: ProtocolAddress): Promise<boolean> {
    return (await read(`${SERVICE_PREFIX}session.${addressKey(address)}`)) !== null;
  }

  async deleteSession(address: ProtocolAddress): Promise<void> {
    await this.memory.deleteSession(address);
    await remove(`${SERVICE_PREFIX}session.${addressKey(address)}`);
  }

  async deleteAllSessions(name: string): Promise<void> {
    const deviceIds = await this.getSubDeviceSessions(name);
    await Promise.all(deviceIds.map((deviceId) => this.deleteSession(ProtocolAddress.new(name, deviceId))));
  }

  async getSubDeviceSessions(name: string): Promise<number[]> {
    return [1];
  }
}

export class PersistentKyberPreKeyStore {
  private readonly memory = new InMemoryKyberPreKeyStore();

  async loadKyberPreKey(id: number): Promise<KyberPreKeyRecord> {
    const saved = await read(`${SERVICE_PREFIX}kyber.${id}`);
    if (saved) {
      const record = KyberPreKeyRecord.deserialize(decode(saved));
      await this.memory.saveKyberPreKey(id, record);
      return record;
    }
    return this.memory.loadKyberPreKey(id);
  }

  async saveKyberPreKey(id: number, record: KyberPreKeyRecord): Promise<void> {
    await this.memory.saveKyberPreKey(id, record);
    await write(`${SERVICE_PREFIX}kyber.${id}`, encode(record.serialize()));
  }

  async containsKyberPreKey(id: number): Promise<boolean> {
    return (await read(`${SERVICE_PREFIX}kyber.${id}`)) !== null;
  }

  async markKyberPreKeyUsed(id: number, signedPreKeyId: number, baseKey: PublicKey): Promise<boolean> {
    return this.memory.markKyberPreKeyUsed(id, signedPreKeyId, baseKey);
  }
}
