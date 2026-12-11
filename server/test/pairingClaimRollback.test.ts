import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { withAuthorizedDeviceClaim } from '../lib/firebase';

const app = initializeApp({ projectId: 'demo-folio-notes' }, 'pairing-claim-rollback-tests');
const auth = getAuth(app);
let uid = '';

beforeEach(async () => {
  if (uid) {
    await auth.deleteUser(uid).catch(() => undefined);
  }
  const user = await auth.createUser({ email: `rollback-${Date.now()}-${Math.random()}@example.test` });
  uid = user.uid;
});

afterAll(async () => {
  if (uid) await auth.deleteUser(uid).catch(() => undefined);
  await deleteApp(app);
});

describe('withAuthorizedDeviceClaim', () => {
  it('removes only the temporary deviceId when the pairing operation fails', async () => {
    await auth.setCustomUserClaims(uid, { role: 'reader', theme: 'dark' });

    await expect(
      withAuthorizedDeviceClaim(auth, uid, 'temporary-device', async () => {
        throw new Error('simulated transaction failure');
      })
    ).rejects.toThrow('simulated transaction failure');

    expect((await auth.getUser(uid)).customClaims).toEqual({ role: 'reader', theme: 'dark' });
  });

  it('restores a previous deviceId while preserving unrelated claims', async () => {
    await auth.setCustomUserClaims(uid, { deviceId: 'old-device', role: 'admin' });

    await expect(
      withAuthorizedDeviceClaim(auth, uid, 'new-device', async () => {
        throw new Error('simulated transaction failure');
      })
    ).rejects.toThrow('simulated transaction failure');

    expect((await auth.getUser(uid)).customClaims).toEqual({
      deviceId: 'old-device',
      role: 'admin',
    });
  });

  it('preserves unrelated claims added while the operation is running', async () => {
    await auth.setCustomUserClaims(uid, { role: 'reader' });

    await expect(
      withAuthorizedDeviceClaim(auth, uid, 'temporary-device', async () => {
        await auth.setCustomUserClaims(uid, {
          deviceId: 'temporary-device',
          role: 'reader',
          newlyAddedFlag: true,
        });
        throw new Error('simulated transaction failure');
      })
    ).rejects.toThrow('simulated transaction failure');

    expect((await auth.getUser(uid)).customClaims).toEqual({
      role: 'reader',
      newlyAddedFlag: true,
    });
  });

  it('keeps the deviceId when the pairing operation succeeds', async () => {
    await auth.setCustomUserClaims(uid, { role: 'reader' });

    const result = await withAuthorizedDeviceClaim(auth, uid, 'committed-device', async () => 'created');

    expect(result).toBe('created');
    expect((await auth.getUser(uid)).customClaims).toEqual({
      role: 'reader',
      deviceId: 'committed-device',
    });
  });
});
