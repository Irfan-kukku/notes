import { getFirebaseAdminServices } from '../../lib/firebase';
import {
  readJsonBody,
  requirePost,
  type ApiRequest,
  type ApiResponse,
} from '../../lib/http';
import { PairingRecoveryService } from '../../lib/recovery/PairingRecoveryService';
import type { RecoveryDependencies } from '../../lib/recovery/RecoveryDependencies';

function header(req: ApiRequest, name: string): string {
  const value = req.headers[name] ?? req.headers[name.toLowerCase()];
  return typeof value === 'string' ? value : '';
}

function requestUrl(req: ApiRequest): string {
  return (req as ApiRequest & { url?: string }).url ?? '';
}

function clientIp(req: ApiRequest): string {
  const realIp = header(req, 'x-real-ip').trim();
  if (realIp) return realIp;
  return header(req, 'x-forwarded-for').split(',')[0]?.trim() ?? '';
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<ApiResponse | void> {
  if (!requirePost(req, res)) return;
  const forwardedProto = header(req, 'x-forwarded-proto').split(',')[0]?.trim().toLowerCase();
  if (forwardedProto !== 'https' || requestUrl(req).includes('?')) {
    return res.status(400).json({ error: 'Secure recovery requests must use HTTPS without query parameters.' });
  }

  const authorization = header(req, 'authorization');
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  const operatorSecret = header(req, 'x-pairing-recovery-secret');
  if (!match || !operatorSecret) {
    return res.status(401).json({ error: 'Recovery authorization failed.' });
  }

  try {
    const body = readJsonBody(req);
    if (['idToken', 'token', 'secret', 'suppliedSecret', 'recoverySecret'].some((key) =>
      Object.prototype.hasOwnProperty.call(body, key))) {
      return res.status(400).json({ error: 'Credentials must be supplied in their authorization headers.' });
    }
    const services = getFirebaseAdminServices();
    const dependencies: RecoveryDependencies = {
      db: services.db,
      recoverySecret: process.env.PAIRING_RECOVERY_SECRET ?? '',
      verifyIdToken: async (idToken) => {
        const decoded = await services.auth.verifyIdToken(idToken, true);
        return { uid: decoded.uid, claims: decoded };
      },
      claims: {
        read: async (uid) => {
          const user = await services.auth.getUser(uid);
          return user.customClaims ?? {};
        },
        write: async (uid, claims) => {
          await services.auth.setCustomUserClaims(uid, claims);
        },
      },
    };
    const recovery = new PairingRecoveryService(dependencies);
    if (body.action === 'request-challenge') {
      const result = await recovery.requestChallenge(operatorSecret, match[1], clientIp(req));
      return res.status(200).json(result);
    }
    if (body.action === 'confirm') {
      const result = await recovery.confirm({
        suppliedSecret: operatorSecret,
        idToken: match[1],
        challengeId: typeof body.challengeId === 'string' ? body.challengeId : '',
        challengeToken: typeof body.challengeToken === 'string' ? body.challengeToken : '',
        expectedFingerprint: typeof body.expectedFingerprint === 'string' ? body.expectedFingerprint : '',
        clientIp: clientIp(req),
        replacedUid: typeof body.replacedUid === 'string' ? body.replacedUid : '',
        newUid: typeof body.newUid === 'string' ? body.newUid : '',
        newDeviceId: typeof body.newDeviceId === 'string' ? body.newDeviceId : '',
      });
      return res.status(200).json(result);
    }
    return res.status(400).json({ error: 'Unsupported recovery action.' });
  } catch (error) {
    const statusCode = typeof error === 'object' && error !== null &&
      'statusCode' in error && typeof error.statusCode === 'number'
      ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500
        ? 'The recovery service is temporarily unavailable.'
        : error instanceof Error ? error.message : 'Recovery request failed.',
    });
  }
}
