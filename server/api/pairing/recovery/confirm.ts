import {
  type ApiRequest, type ApiResponse, readJsonBody, requirePost,
} from '../../../lib/http';
import {
  createRecoveryService,
  recoverySecretFromAuthorization,
  survivingDeviceTokenFromAuthorization,
  requireHttpsWithoutQuery,
  sendRecoveryApiError,
  trustedClientIp,
} from '../../../lib/recovery/recoveryApi';

const EXPECTED_FIELDS = ['challengeId', 'challengeToken', 'configFingerprint', 'newDeviceId', 'newUid', 'replacedUid'];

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
    const body = readJsonBody(req);
    const fields = Object.keys(body).sort();
    const expected = [...EXPECTED_FIELDS].sort();
    if (fields.length !== expected.length || fields.some((field, index) => field !== expected[index])) {
      return res.status(400).json({ error: 'Invalid recovery request.' });
    }
    if (EXPECTED_FIELDS.some((field) => typeof body[field] !== 'string')) {
      return res.status(400).json({ error: 'Invalid recovery request.' });
    }
    const result = await createRecoveryService().confirm({
      suppliedSecret, idToken, clientIp,
      challengeId: body.challengeId as string,
      challengeToken: body.challengeToken as string,
      expectedFingerprint: body.configFingerprint as string,
      replacedUid: body.replacedUid as string,
      newUid: body.newUid as string,
      newDeviceId: body.newDeviceId as string,
    });
    return res.status(200).json({
      success: result.success,
      backupId: result.backupId,
      roomId: result.roomId,
      firestoreUpdated: result.firestoreUpdated,
      claimsReconciled: result.claimsReconciled,
      failedClaimCount: result.failedClaimCount,
    });
  } catch (error) {
    return sendRecoveryApiError(res, error);
  }
}
