import { isIP } from 'node:net';
import { getFirebaseAdminServices } from '../firebase';
import { HttpError, type ApiRequest, type ApiResponse } from '../http';
import { PairingRecoveryService } from './PairingRecoveryService';
import { RecoveryServiceError } from './RecoveryDependencies';

function header(req: ApiRequest, name: string): string {
  const value = req.headers[name.toLowerCase()];
  return typeof value === 'string' ? value : '';
}

export function recoverySecretFromAuthorization(req: ApiRequest): string {
  const secret = header(req, 'x-pairing-recovery-secret');
  if (!secret || secret.length > 4096) {
    throw new RecoveryServiceError(401, 'Recovery authorization failed.');
  }
  return secret;
}

export function survivingDeviceTokenFromAuthorization(req: ApiRequest): string {
  const authorization = header(req, 'authorization');
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) throw new RecoveryServiceError(401, 'Surviving-device authorization failed.');
  return match[1];
}

export function requireHttpsWithoutQuery(req: ApiRequest): void {
  const forwardedProto = header(req, 'x-forwarded-proto').split(',')[0]?.trim().toLowerCase();
  const url = (req as ApiRequest & { url?: string }).url ?? '';
  if (forwardedProto !== 'https' || url.includes('?')) {
    throw new HttpError(400, 'Secure recovery requests must use HTTPS without query parameters.');
  }
}

export function trustedClientIp(req: ApiRequest): string {
  const address = header(req, 'x-real-ip').trim();
  if (!address || isIP(address) === 0) {
    throw new HttpError(400, 'Recovery request is invalid.');
  }
  return address;
}

export function createRecoveryService(): PairingRecoveryService {
  const recoverySecret = process.env.PAIRING_RECOVERY_SECRET ?? '';
  if (Buffer.byteLength(recoverySecret, 'utf8') < 32) {
    throw new Error('Recovery service configuration is unavailable.');
  }
  const { auth, db } = getFirebaseAdminServices();
  return new PairingRecoveryService({
    db,
    recoverySecret,
    verifyIdToken: async (idToken) => {
      const decoded = await auth.verifyIdToken(idToken, true);
      return { uid: decoded.uid, claims: decoded };
    },
    claims: {
      async read(uid) {
        const user = await auth.getUser(uid);
        return { ...(user.customClaims ?? {}) };
      },
      async write(uid, claims) {
        await auth.setCustomUserClaims(uid, claims);
      },
    },
  });
}

export function sendRecoveryApiError(res: ApiResponse, error: unknown): ApiResponse {
  if (error instanceof RecoveryServiceError) {
    if (error.statusCode === 401) return res.status(401).json({ error: 'Unauthorized.' });
    if (error.statusCode === 403) return res.status(403).json({ error: 'Surviving-device approval is required.' });
    if (error.statusCode === 429) return res.status(429).json({ error: 'Too many recovery attempts. Try again later.' });
    if (error.statusCode === 409) return res.status(409).json({ error: 'Recovery is not available for this configuration.' });
    return res.status(400).json({ error: 'Invalid recovery request.' });
  }
  if (error instanceof HttpError) return res.status(error.statusCode).json({ error: 'Invalid recovery request.' });
  // Never log credentials, identifiers, IP addresses, challenge data, or pair contents.
  return res.status(500).json({ error: 'Recovery service is temporarily unavailable.' });
}

export function requireEmptyRequestBody(req: ApiRequest): void {
  if (req.body === undefined || req.body === null || req.body === '') return;
  let body: unknown = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { throw new HttpError(400, 'Invalid recovery request.'); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body as Record<string, unknown>).length !== 0) {
    throw new HttpError(400, 'Invalid recovery request.');
  }
}
