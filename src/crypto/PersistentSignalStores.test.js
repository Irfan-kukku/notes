const mockKeychain = new Map();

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

const { PersistentSignalProtocolStore } = require('./PersistentSignalStores');

function arrayBuffer(bytes) {
  return Uint8Array.from(bytes).buffer;
}

describe('PersistentSignalProtocolStore recovery approval isolation', () => {
  beforeEach(() => mockKeychain.clear());

  it('keeps the old peer identity and ratchet session when a replacement UID is approved', async () => {
    const store = new PersistentSignalProtocolStore();
    const oldIdentity = arrayBuffer([1, 2, 3, 4]);
    const replacementIdentity = arrayBuffer([5, 6, 7, 8]);

    await store.saveIdentity('lost-account.1', oldIdentity);
    await store.storeSession('lost-account.1', 'old-ratchet-session');
    await store.approveIdentityExplicitly('replacement-account.1', replacementIdentity);

    expect(await store.isTrustedIdentity('lost-account.1', oldIdentity, 1)).toBe(true);
    expect(await store.loadSession('lost-account.1')).toBe('old-ratchet-session');
    expect(
      await store.isExplicitlyApprovedIdentity('replacement-account.1', replacementIdentity)
    ).toBe(true);
    expect(
      await store.isExplicitlyApprovedIdentity('replacement-account.1', oldIdentity)
    ).toBe(false);
  });

  it('refuses to replace an explicitly approved key for the same UID', async () => {
    const store = new PersistentSignalProtocolStore();
    const approvedIdentity = arrayBuffer([10, 11, 12, 13]);
    const unexpectedIdentity = arrayBuffer([14, 15, 16, 17]);

    await store.approveIdentityExplicitly('replacement-account.1', approvedIdentity);
    await expect(
      store.approveIdentityExplicitly('replacement-account.1', unexpectedIdentity)
    ).rejects.toThrow(/new device verification is required/i);

    expect(
      await store.isExplicitlyApprovedIdentity('replacement-account.1', approvedIdentity)
    ).toBe(true);
    expect(
      await store.isExplicitlyApprovedIdentity('replacement-account.1', unexpectedIdentity)
    ).toBe(false);

    // A stale approval alone must not trust an identity whose actual Signal
    // identity record has disappeared or been replaced.
    mockKeychain.delete('com.folionotes.signal.remote.replacement-account');
    expect(await store.hasExplicitPeerApproval('replacement-account.1')).toBe(false);
  });

  it('persists explicit approvals separately from existing peer-session records', async () => {
    const firstStore = new PersistentSignalProtocolStore();
    const identity = arrayBuffer([21, 22, 23, 24]);

    await firstStore.storeSession('surviving-account.1', 'surviving-session');
    await firstStore.approveIdentityExplicitly('replacement-account.1', identity);

    const reloadedStore = new PersistentSignalProtocolStore();
    expect(await reloadedStore.loadSession('surviving-account.1')).toBe('surviving-session');
    expect(
      await reloadedStore.isExplicitlyApprovedIdentity('replacement-account.1', identity)
    ).toBe(true);
  });
});
