import {
  type ApiRequest,
  type ApiResponse,
  requirePost,
} from '../../../lib/http';
import {
  createRecoveryService,
  recoverySecretFromAuthorization,
  requireEmptyRequestBody,
  sendRecoveryApiError,
  trustedClientIp,
} from '../../../lib/recovery/recoveryApi';

export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<ApiResponse | void> {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (!requirePost(req, res)) return;

  try {
    const suppliedSecret = recoverySecretFromAuthorization(req);
    const clientIp = trustedClientIp(req);
    requireEmptyRequestBody(req);

    const challenge = await createRecoveryService().requestChallenge(suppliedSecret, clientIp);
    return res.status(200).json({
      challengeId: challenge.challengeId,
      challengeToken: challenge.challengeToken,
      configFingerprint: challenge.configFingerprint,
      expiresAt: challenge.expiresAt,
    });
  } catch (error) {
    return sendRecoveryApiError(res, error);
  }
}
