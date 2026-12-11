import { describe, expect, it, vi } from 'vitest';
import {
  recoverySecretFromAuthorization,
  survivingDeviceTokenFromAuthorization,
  requireHttpsWithoutQuery,
  requireEmptyRequestBody,
  sendRecoveryApiError,
  trustedClientIp,
} from '../lib/recovery/recoveryApi';
import { RecoveryServiceError } from '../lib/recovery/RecoveryDependencies';
import type { ApiRequest, ApiResponse } from '../lib/http';

function request(headers: ApiRequest['headers'] = {}, body?: unknown, url?: string): ApiRequest {
  return { method: 'POST', headers, body, ...(url ? { url } : {}) } as ApiRequest;
}
function responseMock(): ApiResponse & { statusCode?: number; body?: unknown } {
  const response = {
    statusCode: 200 as number | undefined,
    body: undefined as unknown,
    setHeader: vi.fn(),
    status(code: number) { response.statusCode = code; return response; },
    json(value: unknown) { response.body = value; return response; },
    end: vi.fn(),
  };
  return response;
}

describe('recovery HTTP boundary helpers', () => {
  it('accepts the operator secret only from its dedicated header', () => {
    const secret = 'a-test-secret-that-is-only-in-the-dedicated-header';
    expect(recoverySecretFromAuthorization(request({ 'x-pairing-recovery-secret': secret }))).toBe(secret);
    expect(() => recoverySecretFromAuthorization(request({ authorization: `Bearer ${secret}` }))).toThrow();
    expect(() => recoverySecretFromAuthorization(request({}, { secret }))).toThrow();
  });
  it('accepts the surviving Firebase ID token only as a Bearer authorization header', () => {
    const token = 'firebase-id-token-value';
    expect(survivingDeviceTokenFromAuthorization(request({ authorization: `Bearer ${token}` }))).toBe(token);
    expect(() => survivingDeviceTokenFromAuthorization(request({ 'x-pairing-recovery-secret': token }))).toThrow();
  });
  it('requires HTTPS and rejects every query string', () => {
    expect(() => requireHttpsWithoutQuery(request({ 'x-forwarded-proto': 'https' }, {}, '/api/pairing/recovery/challenge'))).not.toThrow();
    expect(() => requireHttpsWithoutQuery(request({ 'x-forwarded-proto': 'http' }))).toThrow();
    expect(() => requireHttpsWithoutQuery(request({ 'x-forwarded-proto': 'https' }, {}, '/api/pairing/recovery?secret=x'))).toThrow();
  });
  it('uses only Vercel-provided x-real-ip', () => {
    expect(trustedClientIp(request({ 'x-real-ip': '203.0.113.9' }))).toBe('203.0.113.9');
    expect(trustedClientIp(request({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1');
    expect(() => trustedClientIp(request({ 'x-forwarded-for': '203.0.113.9' }))).toThrow();
    expect(() => trustedClientIp(request({ 'x-real-ip': 'not-an-ip' }))).toThrow();
  });
  it('allows only an empty body on challenge creation', () => {
    expect(() => requireEmptyRequestBody(request())).not.toThrow();
    expect(() => requireEmptyRequestBody(request({}, {}))).not.toThrow();
    expect(() => requireEmptyRequestBody(request({}, { secret: 'must-not-be-here' }))).toThrow();
  });
  it('returns generic errors without reflecting service exception details', () => {
    const response = responseMock();
    sendRecoveryApiError(response, new RecoveryServiceError(401, 'sensitive-secret-value'));
    expect(response.statusCode).toBe(401);
    expect(response.body).toEqual({ error: 'Unauthorized.' });
    expect(JSON.stringify(response.body)).not.toContain('sensitive-secret-value');
  });
  it('returns a distinct forbidden response for missing surviving-device approval', () => {
    const response = responseMock();
    sendRecoveryApiError(response, new RecoveryServiceError(403, 'private detail'));
    expect(response.statusCode).toBe(403);
    expect(response.body).toEqual({ error: 'Surviving-device approval is required.' });
  });
  it('returns the generic rate-limit response', () => {
    const response = responseMock();
    sendRecoveryApiError(response, new RecoveryServiceError(429, 'hashed-ip-must-not-leak'));
    expect(response.statusCode).toBe(429);
    expect(response.body).toEqual({ error: 'Too many recovery attempts. Try again later.' });
  });
});
