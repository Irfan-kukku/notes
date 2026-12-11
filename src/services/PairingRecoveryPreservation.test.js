const mockKeychain = new Map();
const mockMessageStorage = new Map();
const nodeCrypto = require('crypto');

jest.doMock('react-native-quick-crypto', () => ({
  ...nodeCrypto,
  // React Native QuickCrypto accepts ArrayBuffer inputs. Node's crypto module
  // does not, so adapt only the test double without changing production code.
  createHash: (algorithm) => {
    const hash = nodeCrypto.createHash(algorithm);
    return {
      update(data, encoding) {
        hash.update(data instanceof ArrayBuffer ? Buffer.from(data) : data, encoding);
        return this;
      },
      digest(encoding) {
        return hash.digest(encoding);
      },
    };
  },
}));
jest.doMock('react-native-mmkv', () => ({
  MMKV: class MockMMKV {
    getString(key) {
      return mockMessageStorage.get(key);
    }
    set(key, value) {
      mockMessageStorage.set(key, value);
    }
    delete(key) {
      mockMessageStorage.delete(key);
    }
  },
}));
jest.doMock('../security/SafeKeychain', () => ({
  SafeKeychain: {
    getGenericPassword: async ({ service }) => {
      const password = mockKeychain.get(service);
      return password === undefined ? null : { username: 'test', password };
    },
    setGenericPassword: async (_username, password, { service }) => {
      mockKeychain.set(service, password);
      return true;
    },
    resetGenericPassword: async ({ service }) => {
      mockKeychain.delete(service);
      return true;
    },
  },
}));

const { MessageCache } = require('./MessageCache');
const { PersistentSignalProtocolStore } = require('../crypto/PersistentSignalStores');

function arrayBuffer(bytes) {
  return Uint8Array.from(bytes).buffer;
}

describe('pairing recovery local-data preservation', () => {
  beforeEach(() => {
    mockKeychain.clear();
    mockMessageStorage.clear();
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: nodeCrypto.webcrypto,
    });
  });

  it('keeps the existing encrypted message cache and old Signal session when a new peer UID is approved', async () => {
    const vaultMasterKey = Buffer.alloc(32, 7);
    const roomId = 'pair_existing-room';
    const originalMessage = {
      id: 'cached-message-1',
      senderId: 'surviving-user',
      recipientId: 'lost-user',
      createdAt: 100,
      deliveryStatus: 'sent',
      content: {
        kind: 'text',
        text: 'History must remain available on the surviving device.',
        sentAtClientTimestamp: 100,
      },
      reactions: {},
    };

    new MessageCache(vaultMasterKey, roomId).save([originalMessage]);

    const signalStore = new PersistentSignalProtocolStore();
    const oldPeerIdentity = arrayBuffer([1, 3, 5, 7]);
    const replacementPeerIdentity = arrayBuffer([2, 4, 6, 8]);
    await signalStore.saveIdentity('lost-user.1', oldPeerIdentity);
    await signalStore.storeSession('lost-user.1', 'existing-double-ratchet-session');
    await signalStore.approveIdentityExplicitly('replacement-user.1', replacementPeerIdentity);

    const reopenedCache = new MessageCache(vaultMasterKey, roomId);
    expect(reopenedCache.load()).toEqual([originalMessage]);
    expect(await signalStore.loadSession('lost-user.1')).toBe('existing-double-ratchet-session');
    expect(await signalStore.isTrustedIdentity('lost-user.1', oldPeerIdentity, 1)).toBe(true);
  });
});
