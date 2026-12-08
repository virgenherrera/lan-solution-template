import { createHmac, timingSafeEqual } from 'node:crypto';
import { ROLES, SURFACES, type Role, type Surface } from './model.js';

export interface TokenClaims {
  readonly deviceId: string;
  readonly surface: Surface;
  readonly role: Role;
  readonly exp: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isClaims(value: unknown): value is TokenClaims {
  return (
    isRecord(value) &&
    typeof value.deviceId === 'string' &&
    typeof value.exp === 'number' &&
    typeof value.surface === 'string' &&
    (SURFACES as readonly string[]).includes(value.surface) &&
    typeof value.role === 'string' &&
    (ROLES as readonly string[]).includes(value.role)
  );
}

function mac(body: string, key: Buffer): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

export function sign(claims: TokenClaims, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${mac(body, key)}`;
}

export function verify(
  token: string,
  key: Buffer,
  now: number,
): TokenClaims | null {
  const [body = '', signature = '', extra] = token.split('.');
  if (body === '' || signature === '' || extra !== undefined) return null;
  const expected = Buffer.from(mac(body, key), 'base64url');
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!isClaims(claims) || claims.exp <= now) return null;
  return claims;
}
