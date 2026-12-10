import crypto from 'node:crypto';

const DEFAULT_TTL_SECONDS = 15 * 60;

function resolveExportSecret(): string {
  return (
    process.env.EXPORT_TOKEN_SECRET?.trim() ||
    process.env.LINE_CHANNEL_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    ''
  );
}

function buildCanonicalPayload(start: string | undefined, end: string | undefined, exp: number | string): string {
  return `excel:${start || ''}:${end || ''}:${exp}`;
}

/**
 * Signs a short-lived HMAC-SHA256 token authorizing an Excel export for the given date range.
 */
export function signExcelExportToken(params: {
  start?: string;
  end?: string;
  ttlSeconds?: number;
}): { exp: number; sig: string } | null {
  const secret = resolveExportSecret();
  if (!secret) return null;

  const ttl =
    typeof params.ttlSeconds === 'number' && Number.isFinite(params.ttlSeconds)
      ? Math.floor(params.ttlSeconds)
      : DEFAULT_TTL_SECONDS;
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload = buildCanonicalPayload(params.start, params.end, exp);
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return { exp, sig };
}

/**
 * Verifies an HMAC-SHA256 Excel export token using constant-time comparison and expiry check.
 */
export function verifyExcelExportToken(params: {
  start?: string;
  end?: string;
  exp: number | string;
  sig: string;
}): { valid: boolean; reason?: 'missing_secret' | 'invalid_sig' | 'expired' } {
  const secret = resolveExportSecret();
  if (!secret) {
    return { valid: false, reason: 'missing_secret' };
  }

  if (!params.sig || typeof params.sig !== 'string') {
    return { valid: false, reason: 'invalid_sig' };
  }

  const rawExp = typeof params.exp === 'string' ? params.exp.trim() : String(params.exp);
  const expNum = Number(rawExp);
  if (!rawExp || !Number.isFinite(expNum) || !Number.isInteger(expNum)) {
    return { valid: false, reason: 'invalid_sig' };
  }

  const payload = buildCanonicalPayload(params.start, params.end, expNum);
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  const sigBuf = Buffer.from(params.sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid_sig' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!(Number.isFinite(expNum) && expNum > nowSec)) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true };
}

/**
 * Builds a signed `/api/export-excel` download URL with expiry metadata.
 */
export function buildSignedExcelUrl(
  appUrl: string,
  params: { start?: string; end?: string; ttlSeconds?: number }
): { url: string; expiresAtIso: string; ttlMinutes: number } | null {
  const token = signExcelExportToken(params);
  if (!token) return null;

  const base = (appUrl || '').trim().replace(/\/+$/, '');
  const qs = new URLSearchParams();
  if (params.start) qs.set('start', params.start);
  if (params.end) qs.set('end', params.end);
  qs.set('exp', String(token.exp));
  qs.set('sig', token.sig);

  const ttl =
    typeof params.ttlSeconds === 'number' && Number.isFinite(params.ttlSeconds)
      ? Math.floor(params.ttlSeconds)
      : DEFAULT_TTL_SECONDS;

  return {
    url: `${base}/api/export-excel?${qs.toString()}`,
    expiresAtIso: new Date(token.exp * 1000).toISOString(),
    ttlMinutes: Math.max(1, Math.round(ttl / 60)),
  };
}
