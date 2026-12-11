import {
  type ApiRequest, type ApiResponse, requirePost,
} from '../../../lib/http';
import {
  createRecoveryService,
  recoverySecretFromAuthorization,
  survivingDeviceTokenFromAuthorization,
  requireHttpsWithoutQuery,
  requireEmptyRequestBody,
  sendRecoveryApiError,
  trustedClientIp,
} from '../../../lib/recovery/recoveryApi';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<ApiResponse | void> {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!requirePost(req, res)) return;
  try {
    requireHttpsWithoutQuery(req);
    const suppliedSecret = recoverySecretFromAuthorization(req);
    const idToken = survivingDeviceTokenFromAuthorization(req);
    const clientIp = trustedClientIp(req);
    requireEmptyRequestBody(req);
    const challenge = await createRecoveryService().requestChallenge(suppliedSecret, idToken, clientIp);
    return res.status(200).json(challenge);
  } catch (error) {
    return sendRecoveryApiError(res, error);
  }
}
