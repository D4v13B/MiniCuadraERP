import * as oidc from 'openid-client';
import crypto from 'node:crypto';
import { getDb, sql } from '@cuadra/db';
import { defineRoute, newRouter } from '../lib/route.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { issueTokens } from './auth.js';
import { rateLimit } from 'express-rate-limit';

/**
 * SEC-04 — SSO OIDC (Authorization Code + PKCE, cliente público).
 * El usuario se vincula por email verificado y debe existir y estar activo (sin auto-registro).
 */
export const oidcRouter = newRouter();
const P = '/api/v1/auth';

let config: Promise<oidc.Configuration> | undefined;
function getConfig() {
  if (!env.oidc.issuer || !env.oidc.clientId) throw new AppError(501, 'oidc_not_configured', 'SSO OIDC no está configurado (OIDC_ISSUER / OIDC_CLIENT_ID)');
  if (process.env.NODE_ENV === 'production' && !env.oidc.issuer.startsWith('https://')) throw new AppError(501, 'oidc_not_configured', 'En producción OIDC_ISSUER debe usar https');
  config ??= oidc
    .discovery(
      new URL(env.oidc.issuer),
      env.oidc.clientId,
      env.oidc.clientSecret ? { client_secret: env.oidc.clientSecret } : undefined,
      env.oidc.clientSecret ? undefined : oidc.None(),
      // Solo en desarrollo el IdP local (Keycloak) corre sobre http; en producción se exige https
      env.oidc.issuer.startsWith('http://') && process.env.NODE_ENV !== 'production' ? { execute: [oidc.allowInsecureRequests] } : undefined,
    )
    .catch((e) => {
      config = undefined;
      console.error('[oidc] discovery', (e as Error).message);
      throw new AppError(502, 'oidc_unavailable', 'No se pudo contactar al proveedor OIDC');
    });
  return config;
}

/** Estado de la transacción de login (state → verifier). En memoria con TTL: suficiente para una instancia del MVP. */
const pending = new Map<string, { verifier: string; nonce: string; exp: number; browser: string }>();
const TTL = 10 * 60_000;
const MAX_PENDING = 10_000;
const COOKIE = 'cuadra_oidc';

oidcRouter.use('/oidc', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, handler: (_q, _r, next) => next(new AppError(429, 'rate_limited', 'Demasiados intentos de SSO')) }));

function readCookie(header: string | undefined, name: string) {
  return header?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1];
}

/** Vincula los claims del IdP con un usuario existente y activo (SEC-04). */
export async function resolveSsoUser(claims: { email?: unknown; email_verified?: unknown } | undefined): Promise<{ id: string; tenantId: string; email: string } | { error: string; detail: string }> {
  const email = String(claims?.email ?? '').trim().toLowerCase();
  if (!email || claims?.email_verified !== true) return { error: 'email_not_verified', detail: 'El IdP no entregó un email verificado' };
  const r = await getDb().execute(sql`SELECT * FROM auth_find_user(${email})`);
  const u = r.rows[0] as { id: string; tenant_id: string; active: boolean } | undefined;
  if (!u || !u.active) return { error: 'user_not_provisioned', detail: 'Su cuenta corporativa no tiene acceso a CuadraERP; contacte al administrador' };
  return { id: u.id, tenantId: u.tenant_id, email };
}

const redirectWith = (params: Record<string, string>) => `${env.frontendUrl}/auth/callback#${new URLSearchParams(params).toString()}`;

defineRoute(oidcRouter, P, { method: 'get', path: '/oidc/login', permission: null, tag: 'Auth', summary: 'Inicia el SSO OIDC (redirige al IdP)' }, async ({ res }) => {
  const cfg = await getConfig();
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const now = Date.now();
  if (pending.size >= MAX_PENDING) for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
  if (pending.size >= MAX_PENDING) throw new AppError(429, 'rate_limited', 'Demasiados inicios de sesión SSO en curso');
  // El state queda ligado a este navegador con una cookie HttpOnly (evita login CSRF)
  const browser = crypto.randomBytes(24).toString('base64url');
  pending.set(state, { verifier, nonce, exp: now + TTL, browser });
  res.cookie(COOKIE, browser, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: TTL, path: '/api/v1/auth/oidc' });
  const url = oidc.buildAuthorizationUrl(cfg, {
    redirect_uri: env.oidc.redirectUri,
    scope: 'openid email profile',
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  });
  res.redirect(302, url.href);
});

defineRoute(oidcRouter, P, { method: 'get', path: '/oidc/callback', permission: null, tag: 'Auth', summary: 'Callback del IdP OIDC' }, async ({ req, res }) => {
  const state = String(req.query.state ?? '');
  const tx = pending.get(state);
  pending.delete(state);
  res.clearCookie(COOKIE, { path: '/api/v1/auth/oidc' });
  const browser = readCookie(req.header('cookie'), COOKIE);
  if (!tx || tx.exp < Date.now() || !browser || browser !== tx.browser) return void res.redirect(302, redirectWith({ error: 'invalid_state', detail: 'La sesión de SSO expiró; intente de nuevo' }));
  try {
    const cfg = await getConfig();
    const current = new URL(req.originalUrl, env.oidc.redirectUri);
    const tokens = await oidc.authorizationCodeGrant(cfg, current, { pkceCodeVerifier: tx.verifier, expectedState: state, expectedNonce: tx.nonce });
    const user = await resolveSsoUser(tokens.claims() as { email?: unknown; email_verified?: unknown } | undefined);
    if ('error' in user) return void res.redirect(302, redirectWith(user));
    const t = await issueTokens(user);
    res.redirect(302, redirectWith({ accessToken: t.accessToken, refreshToken: t.refreshToken, sso: 'oidc' }));
  } catch (e) {
    console.error('[oidc] callback', (e as Error).message);
    res.redirect(302, redirectWith({ error: 'oidc_failed', detail: 'No se pudo completar el inicio de sesión con SSO' }));
  }
});

/** Solo para pruebas: permite simular el paso por el IdP sin red. */
export const __test = { pending, COOKIE };
