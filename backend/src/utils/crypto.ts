import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface SessionTokenPayload {
  sid: string;
  iat: number;
  exp: number;
  v: 1;
}

function base64UrlEncode(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

export function signSessionToken(
  payload: SessionTokenPayload,
  secret: string,
): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): SessionTokenPayload | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 512) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;

  const expected = createHmac('sha256', secret).update(body).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed as Partial<SessionTokenPayload>;
  if (
    candidate.v !== 1 ||
    typeof candidate.sid !== 'string' ||
    typeof candidate.iat !== 'number' ||
    typeof candidate.exp !== 'number' ||
    candidate.exp <= nowSeconds
  ) {
    return null;
  }
  return candidate as SessionTokenPayload;
}

/** Constant-time comparison for optional shared access codes. */
export function safeCompare(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function createSessionId(): string {
  return `ses_${randomBytes(18).toString('base64url')}`;
}

export function randomSecret(bytes = 48): string {
  return randomBytes(bytes).toString('hex');
}
