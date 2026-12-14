import { eq, desc, isNull, and, count } from 'drizzle-orm';
import { apiKeys, auditLog } from '@cuadra/db';
import { ApiKeyInput, ListQuery, OPTIONAL_MODULES, MODULES, type ModuleKey } from '@cuadra/shared';
import { z } from 'zod';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import { audit } from '../lib/audit.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/jwt.js';
import crypto from 'node:crypto';

export const adminRouter = newRouter();
const P = '/api/v1';

const keyCols = { id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, permissions: apiKeys.permissions, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt, createdAt: apiKeys.createdAt };

defineRoute(adminRouter, P, { method: 'get', path: '/admin/api-keys', permission: 'admin:api_keys', tag: 'Administración', summary: 'Listar API keys de la empresa' }, async ({ req }) =>
  tx(req, async (t) => ({ data: await t.select(keyCols).from(apiKeys).orderBy(desc(apiKeys.createdAt)) })),
);

defineRoute(adminRouter, P, { method: 'post', path: '/admin/api-keys', permission: 'admin:api_keys', tag: 'Administración', summary: 'Crear API key (el secreto se muestra una sola vez)', body: ApiKeyInput }, async ({ req, body }) => {
  if (req.ctx.authType === 'api_key') throw forbidden('Una API key no puede crear otras API keys');
  // BR-RBAC-003: permisos ⊆ los del creador
  const extra = body.permissions.filter((p) => !req.ctx.permissions.has(p as never));
  if (extra.length) throw badRequest(`No puede delegar permisos que no tiene: ${extra.join(', ')}`);
  const prefix = crypto.randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, '').padEnd(8, 'x').slice(0, 8);
  const secret = `ck_${prefix}_${randomToken(24)}`;
  return tx(req, async (t) => {
    const [row] = await t
      .insert(apiKeys)
      .values({ tenantId: req.ctx.tenantId, companyId: req.ctx.companyId, userId: req.ctx.userId, name: body.name, prefix, keyHash: sha256(secret), permissions: body.permissions })
      .returning(keyCols);
    await audit(t, req.ctx, 'create', 'api_key', row.id, null, { name: row.name, prefix, permissions: row.permissions });
    return { ...row, secret };
  });
});

defineRoute(adminRouter, P, { method: 'delete', path: '/admin/api-keys/:id', permission: 'admin:api_keys', tag: 'Administración', summary: 'Revocar API key' }, async ({ req, params }) =>
  tx(req, async (t) => {
    const [row] = await t.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, params.id), isNull(apiKeys.revokedAt))).returning(keyCols);
    if (!row) throw notFound('API key');
    await audit(t, req.ctx, 'revoke', 'api_key', row.id, null, { prefix: row.prefix });
    return row;
  }),
);

defineRoute(
  adminRouter,
  P,
  { method: 'get', path: '/audit-log', permission: 'audit:read', tag: 'Administración', summary: 'Bitácora de auditoría', query: ListQuery.extend({ entity: z.string().optional(), channel: z.string().optional() }) },
  async ({ req, query }) =>
    tx(req, async (t) => {
      const where = and(query.entity ? eq(auditLog.entity, query.entity) : undefined, query.channel ? eq(auditLog.channel, query.channel) : undefined);
      const data = await t.select().from(auditLog).where(where).orderBy(desc(auditLog.id)).limit(query.limit).offset(query.offset);
      const [{ total }] = await t.select({ total: count() }).from(auditLog).where(where);
      return { data, total };
    }),
);

// BR-TEN-004 — módulos opcionales
defineRoute(adminRouter, P, { method: 'get', path: '/modules/:module', permission: 'dashboard:read', tag: 'Módulos', summary: 'Estado de un módulo opcional' }, async ({ req, params }) => {
  const m = params.module as ModuleKey;
  if (!(MODULES as readonly string[]).includes(m)) throw notFound('Módulo');
  if (!req.ctx.planModules.has(m)) throw forbidden(`El módulo "${m}" no está en su plan`, 'module_not_in_plan');
  if (OPTIONAL_MODULES.includes(m)) throw new AppError(501, 'module_not_implemented', `El módulo "${m}" está contratado pero aún no está disponible en el MVP`);
  return { module: m, enabled: true };
});
