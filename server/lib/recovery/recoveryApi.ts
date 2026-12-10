import { isIP } from 'node:net';
import { getFirebaseAdminServices } from '../firebase';
import { HttpError, type ApiRequest, type ApiResponse } from '../http';
import { PairingRecoveryService } from './PairingRecoveryService';
import { RecoveryServiceError } from './RecoveryDependencies';

export function recoverySecretFromAuthorization(req: ApiRequest): string {
  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string') {
    throw new RecoveryServiceError(401, 'Recovery authorization failed.');
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) {
    throw new RecoveryServiceError(401, 'Recovery authorization failed.');
  }
  return match[1];
}

export function trustedClientIp(req: ApiRequest): string {
  // Vercel sets x-real-ip at the edge. Do not trust a client-supplied
  // x-forwarded-for chain as a fallback for security-sensitive rate limits.
  const header = req.headers['x-real-ip'];
  const address = typeof header === 'string' ? header.trim() : '';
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
    if (error.statusCode === 401) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }
    if (error.statusCode === 429) {
      return res.status(429).json({ error: 'Too many recovery attempts. Try again later.' });
    }
    if (error.statusCode === 409) {
      return res.status(409).json({ error: 'Recovery is not available for this configuration.' });
    }
    return res.status(400).json({ error: 'Invalid recovery request.' });
  }

  if (error instanceof HttpError) {
    return res.status(error.statusCode).json({ error: 'Invalid recovery request.' });
  }

  // Deliberately do not log exception values, headers, IP addresses, config,
  // challenge tokens, custom claims, or recovery secrets.
  return res.status(500).json({ error: 'Recovery service is temporarily unavailable.' });
}

export function requireEmptyRequestBody(req: ApiRequest): void {
  if (req.body === undefined || req.body === null || req.body === '') return;
  let body: unknown = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      throw new HttpError(400, 'Invalid recovery request.');
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body as Record<string, unknown>).length !== 0) {
    throw new HttpError(400, 'Invalid recovery request.');
  }
}
