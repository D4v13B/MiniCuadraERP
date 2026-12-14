import * as oidc from 'openid-client';
import crypto from 'node:crypto';
import { getDb, sql } from '@cuadra/db';
import { defineRoute, newRouter } from '../lib/route.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { issueTokens } from './auth.js';

/**
 * SEC-04 — SSO OIDC (Authorization Code + PKCE, cliente público).
 * El usuario se vincula por email verificado y debe existir y estar activo (sin auto-registro).
 */
export const oidcRouter = newRouter();
const P = '/api/v1/auth';

let config: Promise<oidc.Configuration> | undefined;
function getConfig() {
  if (!env.oidc.issuer || !env.oidc.clientId) throw new AppError(501, 'oidc_not_configured', 'SSO OIDC no está configurado (OIDC_ISSUER / OIDC_CLIENT_ID)');
  config ??= oidc
    .discovery(
      new URL(env.oidc.issuer),
      env.oidc.clientId,
      env.oidc.clientSecret ? { client_secret: env.oidc.clientSecret } : undefined,
      env.oidc.clientSecret ? undefined : oidc.None(),
      // Solo en desarrollo el IdP local (Keycloak) corre sobre http
      env.oidc.issuer.startsWith('http://') ? { execute: [oidc.allowInsecureRequests] } : undefined,
    )
    .catch((e) => {
      config = undefined;
      throw new AppError(502, 'oidc_unavailable', `No se pudo contactar al proveedor OIDC: ${(e as Error).message}`);
    });
  return config;
}

/** Estado de la transacción de login (state → verifier). En memoria con TTL: suficiente para una instancia del MVP. */
const pending = new Map<string, { verifier: string; nonce: string; exp: number }>();
const TTL = 10 * 60_000;

const redirectWith = (params: Record<string, string>) => `${env.frontendUrl}/auth/callback#${new URLSearchParams(params).toString()}`;

defineRoute(oidcRouter, P, { method: 'get', path: '/oidc/login', permission: null, tag: 'Auth', summary: 'Inicia el SSO OIDC (redirige al IdP)' }, async ({ res }) => {
  const cfg = await getConfig();
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const now = Date.now();
  for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
  pending.set(state, { verifier, nonce, exp: now + TTL });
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
  if (!tx || tx.exp < Date.now()) return void res.redirect(302, redirectWith({ error: 'invalid_state', detail: 'La sesión de SSO expiró; intente de nuevo' }));
  try {
    const cfg = await getConfig();
    const current = new URL(req.originalUrl, env.oidc.redirectUri);
    const tokens = await oidc.authorizationCodeGrant(cfg, current, { pkceCodeVerifier: tx.verifier, expectedState: state, expectedNonce: tx.nonce });
    const claims = tokens.claims();
    const email = String(claims?.email ?? '').toLowerCase();
    if (!email || claims?.email_verified !== true) return void res.redirect(302, redirectWith({ error: 'email_not_verified', detail: 'El IdP no entregó un email verificado' }));
    const r = await getDb().execute(sql`SELECT * FROM auth_find_user(${email})`);
    const u = r.rows[0] as { id: string; tenant_id: string; active: boolean } | undefined;
    if (!u || !u.active) return void res.redirect(302, redirectWith({ error: 'user_not_provisioned', detail: `El usuario ${email} no existe o está inactivo en CuadraERP` }));
    const t = await issueTokens({ id: u.id, tenantId: u.tenant_id, email });
    res.redirect(302, redirectWith({ accessToken: t.accessToken, refreshToken: t.refreshToken, sso: 'oidc' }));
  } catch (e) {
    console.error('[oidc] callback', (e as Error).message);
    res.redirect(302, redirectWith({ error: 'oidc_failed', detail: 'No se pudo completar el inicio de sesión con SSO' }));
  }
});

export const __test = { pending, randomId: () => crypto.randomUUID() };
