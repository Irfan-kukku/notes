import {
  type ApiRequest,
  type ApiResponse,
  readJsonBody,
  requirePost,
} from '../../../lib/http';
import {
  createRecoveryService,
  recoverySecretFromAuthorization,
  sendRecoveryApiError,
  trustedClientIp,
} from '../../../lib/recovery/recoveryApi';

const EXPECTED_FIELDS = ['challengeId', 'challengeToken', 'configFingerprint'];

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
    const body = readJsonBody(req);

    const fields = Object.keys(body).sort();
    if (
      fields.length !== EXPECTED_FIELDS.length ||
      fields.some((field, index) => field !== [...EXPECTED_FIELDS].sort()[index])
    ) {
      return res.status(400).json({ error: 'Invalid recovery request.' });
    }

    if (
      typeof body.challengeId !== 'string' ||
      typeof body.challengeToken !== 'string' ||
      typeof body.configFingerprint !== 'string'
    ) {
      return res.status(400).json({ error: 'Invalid recovery request.' });
    }

    const result = await createRecoveryService().confirm({
      suppliedSecret,
      clientIp,
      challengeId: body.challengeId,
      challengeToken: body.challengeToken,
      expectedFingerprint: body.configFingerprint,
    });

    // The reset is already committed even when a legacy custom-claim cleanup
    // fails. Report that state without exposing any former member identifiers.
    return res.status(200).json({
      success: true,
      claimsCleanup: result.claimsCleanup,
    });
  } catch (error) {
    return sendRecoveryApiError(res, error);
  }
}
