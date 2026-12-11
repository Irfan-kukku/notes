import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '../lib/http';

const mocks = vi.hoisted(() => ({
  createRecoveryService: vi.fn(),
  recoverySecretFromAuthorization: vi.fn(),
  survivingDeviceTokenFromAuthorization: vi.fn(),
  requireHttpsWithoutQuery: vi.fn(),
  trustedClientIp: vi.fn(),
  requireEmptyRequestBody: vi.fn(),
  sendRecoveryApiError: vi.fn(),
  requestChallenge: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock('../lib/recovery/recoveryApi', () => ({
  createRecoveryService: mocks.createRecoveryService,
  recoverySecretFromAuthorization: mocks.recoverySecretFromAuthorization,
  survivingDeviceTokenFromAuthorization: mocks.survivingDeviceTokenFromAuthorization,
  requireHttpsWithoutQuery: mocks.requireHttpsWithoutQuery,
  trustedClientIp: mocks.trustedClientIp,
  requireEmptyRequestBody: mocks.requireEmptyRequestBody,
  sendRecoveryApiError: mocks.sendRecoveryApiError,
}));
import challengeHandler from '../api/pairing/recovery/challenge';
import confirmHandler from '../api/pairing/recovery/confirm';

function makeResponse(): ApiResponse & { statusCode: number; body?: unknown; headers: Record<string, string> } {
  const response = {
    statusCode: 200, body: undefined as unknown, headers: {} as Record<string, string>,
    setHeader(name: string, value: string) { response.headers[name] = value; },
    status(code: number) { response.statusCode = code; return response; },
    json(value: unknown) { response.body = value; return response; },
    end() {},
  };
  return response;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.recoverySecretFromAuthorization.mockReturnValue('operator-secret-header-value');
  mocks.survivingDeviceTokenFromAuthorization.mockReturnValue('firebase-survivor-token');
  mocks.requireHttpsWithoutQuery.mockImplementation(() => undefined);
  mocks.trustedClientIp.mockReturnValue('203.0.113.9');
  mocks.requireEmptyRequestBody.mockImplementation(() => undefined);
  mocks.requestChallenge.mockResolvedValue({
    challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
    challengeToken: 'one-time-token-value', configFingerprint: 'a'.repeat(64),
    expiresAt: 1_800_000_300_000,
  });
  mocks.confirm.mockResolvedValue({
    success: true, backupId: 'internal-backup-id', roomId: 'pair_existing-room',
    firestoreUpdated: true, claimsReconciled: true, failedClaimCount: 0,
  });
  mocks.createRecoveryService.mockReturnValue({ requestChallenge: mocks.requestChallenge, confirm: mocks.confirm });
});

describe('pairing recovery routes', () => {
  const headers = {
    authorization: 'Bearer firebase-survivor-token',
    'x-pairing-recovery-secret': 'operator-secret-header-value',
    'x-real-ip': '203.0.113.9',
    'x-forwarded-proto': 'https',
  };
  it('returns a one-use challenge using two separate authorization headers', async () => {
    const response = makeResponse();
    await challengeHandler({ method: 'POST', headers, body: {} }, response);
    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
      challengeToken: 'one-time-token-value', configFingerprint: 'a'.repeat(64),
    });
    expect(JSON.stringify(response.body)).not.toContain('operator-secret-header-value');
    expect(response.headers['Cache-Control']).toBe('no-store, max-age=0');
    expect(mocks.requestChallenge).toHaveBeenCalledWith(
      'operator-secret-header-value', 'firebase-survivor-token', '203.0.113.9',
    );
  });
  it('confirms only the exact replacement fields and returns safe result metadata', async () => {
    const response = makeResponse();
    const body = {
      challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
      challengeToken: 'one-time-token-value', configFingerprint: 'a'.repeat(64),
      replacedUid: 'lost-user', newUid: 'replacement-user',
      newDeviceId: 'replacement-device-id-012345678901234567890',
    };
    await confirmHandler({ method: 'POST', headers, body }, response);
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      success: true, backupId: 'internal-backup-id', roomId: 'pair_existing-room',
      firestoreUpdated: true, claimsReconciled: true, failedClaimCount: 0,
    });
    expect(mocks.confirm).toHaveBeenCalledWith({
      suppliedSecret: 'operator-secret-header-value',
      idToken: 'firebase-survivor-token',
      clientIp: '203.0.113.9',
      challengeId: body.challengeId,
      challengeToken: body.challengeToken,
      expectedFingerprint: body.configFingerprint,
      replacedUid: body.replacedUid,
      newUid: body.newUid,
      newDeviceId: body.newDeviceId,
    });
  });
  it('rejects extra confirm fields rather than accepting credentials in the body', async () => {
    const response = makeResponse();
    await confirmHandler({
      method: 'POST', headers,
      body: {
        challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
        challengeToken: 'one-time-token-value', configFingerprint: 'a'.repeat(64),
        replacedUid: 'lost-user', newUid: 'replacement-user',
        newDeviceId: 'replacement-device-id-012345678901234567890',
        authValue: 'must-not-be-accepted',
      },
    }, response);
    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid recovery request.' });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
  it('rejects a query string before attempting recovery', async () => {
    const response = makeResponse();
    mocks.requireHttpsWithoutQuery.mockImplementation(() => { throw new Error('query string rejected'); });
    await challengeHandler({ method: 'POST', headers, body: {}, url: '/api/pairing/recovery/challenge?secret=x' } as never, response);
    expect(mocks.requestChallenge).not.toHaveBeenCalled();
  });
});
