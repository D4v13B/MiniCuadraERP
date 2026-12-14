import { SignJWT, jwtVerify } from 'jose';
import crypto from 'node:crypto';

export interface AccessClaims {
  sub: string;
  tid: string;
  email: string;
}

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signAccessToken(claims: AccessClaims, secret: string, ttl = '15m'): Promise<string> {
  return new SignJWT({ tid: claims.tid, email: claims.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer('cuadra-erp')
    .setAudience('cuadra-api')
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(key(secret));
}

/** Compartida con ai-orchestrator (SPEC-06 paso 1). */
export async function verifyAccessToken(token: string, secret: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, key(secret), { issuer: 'cuadra-erp', audience: 'cuadra-api', algorithms: ['HS256'] });
  if (!payload.sub || typeof payload.tid !== 'string') throw new Error('Token sin claims requeridos');
  return { sub: payload.sub, tid: payload.tid, email: String(payload.email ?? '') };
}

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
