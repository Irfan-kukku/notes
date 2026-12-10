import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '../lib/http';

const mocks = vi.hoisted(() => ({
  createRecoveryService: vi.fn(),
  recoverySecretFromAuthorization: vi.fn(),
  trustedClientIp: vi.fn(),
  requireEmptyRequestBody: vi.fn(),
  sendRecoveryApiError: vi.fn(),
  requestChallenge: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock('../lib/recovery/recoveryApi', () => ({
  createRecoveryService: mocks.createRecoveryService,
  recoverySecretFromAuthorization: mocks.recoverySecretFromAuthorization,
  trustedClientIp: mocks.trustedClientIp,
  requireEmptyRequestBody: mocks.requireEmptyRequestBody,
  sendRecoveryApiError: mocks.sendRecoveryApiError,
}));

import challengeHandler from '../api/pairing/recovery/challenge';
import confirmHandler from '../api/pairing/recovery/confirm';

function makeResponse(): ApiResponse & {
  statusCode: number;
  body?: unknown;
  headers: Record<string, string>;
} {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      response.headers[name] = value;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(value: unknown) {
      response.body = value;
      return response;
    },
    end() {},
  };
  return response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.recoverySecretFromAuthorization.mockReturnValue('test-secret-value');
  mocks.trustedClientIp.mockReturnValue('203.0.113.9');
  mocks.requireEmptyRequestBody.mockImplementation(() => undefined);
  mocks.requestChallenge.mockResolvedValue({
    challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
    challengeToken: 'one-time-token-value',
    configFingerprint: 'a'.repeat(64),
    expiresAt: 1_800_000_300_000,
  });
  mocks.confirm.mockResolvedValue({
    success: true,
    backupId: 'internal-backup-id',
    claimsCleanup: 'complete',
  });
  mocks.createRecoveryService.mockReturnValue({
    requestChallenge: mocks.requestChallenge,
    confirm: mocks.confirm,
  });
});

describe('pairing recovery routes', () => {
  it('returns a one-use challenge without reflecting the authorization value', async () => {
    const response = makeResponse();
    await challengeHandler({
      method: 'POST',
      headers: { authorization: 'Bearer test-secret-value', 'x-real-ip': '203.0.113.9' },
      body: {},
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
      challengeToken: 'one-time-token-value',
      configFingerprint: 'a'.repeat(64),
    });
    expect(JSON.stringify(response.body)).not.toContain('test-secret-value');
    expect(response.headers['Cache-Control']).toBe('no-store, max-age=0');
    expect(mocks.requestChallenge).toHaveBeenCalledWith('test-secret-value', '203.0.113.9');
  });

  it('confirms only the exact expected challenge fields and returns cleanup status', async () => {
    const response = makeResponse();
    const body = {
      challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
      challengeToken: 'one-time-token-value',
      configFingerprint: 'a'.repeat(64),
    };
    await confirmHandler({
      method: 'POST',
      headers: { authorization: 'Bearer test-secret-value', 'x-real-ip': '203.0.113.9' },
      body,
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ success: true, claimsCleanup: 'complete' });
    expect(mocks.confirm).toHaveBeenCalledWith({
      suppliedSecret: 'test-secret-value',
      clientIp: '203.0.113.9',
      challengeId: body.challengeId,
      challengeToken: body.challengeToken,
      expectedFingerprint: body.configFingerprint,
    });
  });

  it('rejects extra confirm fields rather than accepting auth values in the body', async () => {
    const response = makeResponse();
    await confirmHandler({
      method: 'POST',
      headers: { authorization: 'Bearer test-secret-value', 'x-real-ip': '203.0.113.9' },
      body: {
        challengeId: 'f1f1f1f1-1111-4111-8111-111111111111',
        challengeToken: 'one-time-token-value',
        configFingerprint: 'a'.repeat(64),
        authValue: 'must-not-be-accepted',
      },
    }, response);

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid recovery request.' });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
