import { rateLimit } from 'express-rate-limit';
import { verify } from '@node-rs/argon2';
import { getDb, sql } from '@cuadra/db';
import { LoginInput, RefreshInput, MODULES } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { env } from '../env.js';
import { randomToken, sha256, signAccessToken } from '../lib/jwt.js';
import { unauthorized } from '../lib/errors.js';
import { withTenantTx } from '@cuadra/db';

export const authRouter = newRouter();
const P = '/api/v1/auth';

// SEC-08: 10 intentos/min por IP
authRouter.use('/login', rateLimit({ windowMs: 60_000, limit: Number(process.env.LOGIN_RATE_LIMIT ?? 10), standardHeaders: true, legacyHeaders: false }));

export async function issueTokens(user: { id: string; tenantId: string; email: string }) {
  const accessToken = await signAccessToken({ sub: user.id, tid: user.tenantId, email: user.email }, env.jwtSecret, env.accessTtl);
  const refreshToken = randomToken(32);
  const r = await getDb().execute(sql`SELECT auth_issue_refresh_token(${user.id}::uuid, ${user.tenantId}::uuid, ${sha256(refreshToken)}, ${env.refreshDays}::int) AS ok`);
  if (!r.rows[0]?.ok) throw unauthorized('Usuario inactivo');
  return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: env.accessTtl };
}

defineRoute(authRouter, P, { method: 'post', path: '/login', permission: null, tag: 'Auth', summary: 'Login con email y contraseña', body: LoginInput, status: 200 }, async ({ body }) => {
  const r = await getDb().execute(sql`SELECT * FROM auth_find_user(${body.email})`);
  const u = r.rows[0] as { id: string; tenant_id: string; name: string; password_hash: string | null; active: boolean } | undefined;
  // Mismo mensaje para usuario inexistente o clave incorrecta (no enumerar usuarios)
  if (!u || !u.active || !u.password_hash || !(await verify(u.password_hash, body.password))) throw unauthorized('Email o contraseña incorrectos');
  const tokens = await issueTokens({ id: u.id, tenantId: u.tenant_id, email: body.email.toLowerCase() });
  return { ...tokens, user: { id: u.id, email: body.email.toLowerCase(), name: u.name } };
});

defineRoute(authRouter, P, { method: 'post', path: '/refresh', permission: null, tag: 'Auth', summary: 'Rota el refresh token', body: RefreshInput, status: 200 }, async ({ body }) => {
  const r = await getDb().execute(sql`SELECT * FROM auth_consume_refresh_token(${sha256(body.refreshToken)})`);
  const u = r.rows[0] as { user_id: string; tenant_id: string; email: string } | undefined;
  if (!u) throw unauthorized('Refresh token inválido, expirado o ya usado');
  return issueTokens({ id: u.user_id, tenantId: u.tenant_id, email: u.email });
});

defineRoute(authRouter, P, { method: 'post', path: '/logout', permission: null, tag: 'Auth', summary: 'Revoca el refresh token', body: RefreshInput, status: 200 }, async ({ body }) => {
  await getDb().execute(sql`SELECT auth_revoke_refresh_token(${sha256(body.refreshToken)})`);
  return { ok: true };
});

defineRoute(authRouter, P, { method: 'get', path: '/me', permission: 'authenticated', tag: 'Auth', summary: 'Usuario, empresas, permisos y módulos' }, async ({ req }) => {
  const c = req.ctx;
  const companies = await withTenantTx({ tenantId: c.tenantId }, async (t) =>
    (
      await t.execute(sql`SELECT c.id, c.name, c.tax_id, c.currency, r.role FROM companies c JOIN user_company_roles r ON r.company_id = c.id AND r.user_id = ${c.userId} ORDER BY c.name`)
    ).rows,
  );
  const user = await withTenantTx({ tenantId: c.tenantId }, async (t) => (await t.execute(sql`SELECT id, email, name FROM users WHERE id = ${c.userId}`)).rows[0]);
  return {
    user,
    tenantId: c.tenantId,
    activeCompanyId: c.companyId,
    role: c.role,
    permissions: [...c.permissions].sort(),
    modules: MODULES.filter((m) => c.planModules.has(m)),
    companies,
    authType: c.authType,
    channel: c.channel,
  };
});
