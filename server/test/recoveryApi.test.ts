import { describe, expect, it, vi } from 'vitest';
import {
  recoverySecretFromAuthorization,
  requireEmptyRequestBody,
  sendRecoveryApiError,
  trustedClientIp,
} from '../lib/recovery/recoveryApi';
import { RecoveryServiceError } from '../lib/recovery/RecoveryDependencies';
import type { ApiRequest, ApiResponse } from '../lib/http';

function request(headers: ApiRequest['headers'] = {}, body?: unknown): ApiRequest {
  return { method: 'POST', headers, body };
}

function responseMock(): ApiResponse & { statusCode?: number; body?: unknown } {
  const response = {
    statusCode: 200 as number | undefined,
    body: undefined as unknown,
    setHeader: vi.fn(),
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(value: unknown) {
      response.body = value;
      return response;
    },
    end: vi.fn(),
  };
  return response;
}

describe('recovery HTTP boundary helpers', () => {
  it('accepts the recovery secret only from a Bearer authorization header', () => {
    const secret = 'a-test-secret-that-is-only-in-an-authorization-header';
    expect(recoverySecretFromAuthorization(request({ authorization: `Bearer ${secret}` }))).toBe(secret);
    expect(() => recoverySecretFromAuthorization(request({}, { secret }))).toThrow();
    expect(() => recoverySecretFromAuthorization(request({ authorization: ['Bearer secret'] }))).toThrow();
  });

  it('uses only Vercel-provided x-real-ip and rejects forwarded values as an untrusted fallback', () => {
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

  it('returns the generic rate-limit response', () => {
    const response = responseMock();
    sendRecoveryApiError(response, new RecoveryServiceError(429, 'hashed-ip-must-not-leak'));
    expect(response.statusCode).toBe(429);
    expect(response.body).toEqual({ error: 'Too many recovery attempts. Try again later.' });
  });
});
