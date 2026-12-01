import { describe, expect, it } from 'vitest';
import {
  createSessionId,
  safeCompare,
  signSessionToken,
  verifySessionToken,
} from '../src/utils/crypto.js';

const secret = 'a'.repeat(48);

describe('session token cryptography', () => {
  it('round-trips a valid signed token', () => {
    const payload = {
      sid: createSessionId(),
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      v: 1 as const,
    };
    const token = signSessionToken(payload, secret);
    expect(verifySessionToken(token, secret)).toMatchObject({ sid: payload.sid, v: 1 });
  });

  it('rejects a token signed with another secret', () => {
    const token = signSessionToken(
      { sid: 'ses_x', iat: 1, exp: Math.floor(Date.now() / 1000) + 60, v: 1 },
      secret,
    );
    expect(verifySessionToken(token, 'b'.repeat(48))).toBeNull();
  });

  it('rejects tampered payloads and expired tokens', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signSessionToken({ sid: 'ses_x', iat: now, exp: now + 60, v: 1 }, secret);
    const [body, signature] = token.split('.');
    const fakeBody = Buffer.from(
      JSON.stringify({ sid: 'ses_attacker', iat: now, exp: now + 60, v: 1 }),
    ).toString('base64url');
    expect(verifySessionToken(`${fakeBody}.${signature}`, secret)).toBeNull();
    expect(verifySessionToken(`${body}.${signature}`, secret)).not.toBeNull();
    expect(verifySessionToken(token, secret, now + 61)).toBeNull();
  });

  it('rejects malformed tokens', () => {
    expect(verifySessionToken('', secret)).toBeNull();
    expect(verifySessionToken('only-one-part', secret)).toBeNull();
    expect(verifySessionToken('a.b.c', secret)).toBeNull();
  });

  it('compares access codes in constant time semantics', () => {
    expect(safeCompare('open-sesame', 'open-sesame')).toBe(true);
    expect(safeCompare('open-sesame', 'open-sesamf')).toBe(false);
    expect(safeCompare('short', 'longer-value')).toBe(false);
  });
});
