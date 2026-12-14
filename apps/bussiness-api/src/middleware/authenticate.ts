import type { RequestHandler } from 'express';
import crypto from 'node:crypto';
import { getDb, withTenantTx, sql } from '@cuadra/db';
import { permissionsForRole, type Permission, type ModuleKey } from '@cuadra/shared';
import { env } from '../env.js';
import { verifyAccessToken, sha256 } from '../lib/jwt.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import type { Channel } from '../lib/context.js';

const INTERNAL_CHANNELS = new Set(['mcp', 'ai']);

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Autentica (JWT o API key) y resuelve el contexto tenant/empresa/rol/permisos.
 * BR-TEN-002, BR-RBAC-003, BR-AUD-001 (canal), SEC-02/03/05.
 */
export const authenticate: RequestHandler = async (req, res, next) => {
  const incoming = req.header('x-request-id');
  const requestId = incoming && /^[A-Za-z0-9._-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('x-request-id', requestId);

  let userId: string;
  let tenantId: string;
  let authType: 'jwt' | 'api_key';
  let keyPermissions: string[] | undefined;
  let keyCompany: string | undefined;

  const apiKey = req.header('x-api-key');
  const authz = req.header('authorization');
  if (apiKey) {
    const m = /^ck_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{20,})$/.exec(apiKey);
    if (!m) throw unauthorized('API key con formato inválido');
    const r = await getDb().execute(sql`SELECT * FROM auth_find_api_key(${m[1]})`);
    const k = r.rows[0] as { id: string; user_id: string; tenant_id: string; company_id: string; key_hash: string; permissions: string[]; revoked: boolean } | undefined;
    if (!k || k.revoked || !safeEqual(k.key_hash, sha256(apiKey))) throw unauthorized('API key inválida o revocada');
    await getDb().execute(sql`SELECT auth_touch_api_key(${k.id}::uuid)`);
    userId = k.user_id;
    tenantId = k.tenant_id;
    keyPermissions = k.permissions;
    keyCompany = k.company_id;
    authType = 'api_key';
  } else if (authz?.startsWith('Bearer ')) {
    try {
      const claims = await verifyAccessToken(authz.slice(7), env.jwtSecret);
      userId = claims.sub;
      tenantId = claims.tid;
    } catch {
      throw unauthorized('Token inválido o expirado');
    }
    authType = 'jwt';
  } else {
    throw unauthorized();
  }

  const data = await withTenantTx({ tenantId }, async (t) => {
    const u = await t.execute(sql`SELECT email, active FROM users WHERE id = ${userId}`);
    const roles = await t.execute(sql`SELECT company_id, role FROM user_company_roles WHERE user_id = ${userId} ORDER BY role = 'admin' DESC, company_id`);
    const plan = await t.execute(sql`SELECT plan_modules FROM tenants WHERE id = ${tenantId}`);
    return { user: u.rows[0] as { email: string; active: boolean } | undefined, roles: roles.rows as Array<{ company_id: string; role: string }>, plan: (plan.rows[0]?.plan_modules ?? []) as string[] };
  });
  if (!data.user?.active) throw unauthorized('Usuario inactivo');

  const requested = req.header('x-company-id') ?? keyCompany ?? data.roles[0]?.company_id;
  if (keyCompany && requested !== keyCompany) throw forbidden('La API key está acotada a otra empresa', 'company_not_allowed');
  const membership = data.roles.find((r) => r.company_id === requested);
  if (!membership) throw forbidden('No tiene acceso a la empresa solicitada', 'company_not_allowed');

  let perms = permissionsForRole(membership.role);
  if (keyPermissions) perms = perms.filter((p) => keyPermissions!.includes(p));

  let channel: Channel = authType === 'api_key' ? 'api_key' : 'ui';
  const reqChannel = req.header('x-cuadra-channel');
  const internal = req.header('x-cuadra-internal');
  if (reqChannel && INTERNAL_CHANNELS.has(reqChannel) && internal && safeEqual(internal, env.internalToken)) {
    channel = reqChannel as Channel;
  }

  req.ctx = {
    requestId,
    userId,
    email: data.user.email,
    tenantId,
    companyId: membership.company_id,
    role: membership.role,
    permissions: new Set<Permission>(perms),
    planModules: new Set(data.plan as ModuleKey[]),
    channel,
    authType,
    apiKeyPermissions: keyPermissions,
    apiKeyCompanyId: keyCompany,
  };
  next();
};
