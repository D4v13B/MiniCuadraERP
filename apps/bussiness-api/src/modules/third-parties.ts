import { and, eq, ilike, or, sql, count } from 'drizzle-orm';
import { thirdParties } from '@cuadra/db';
import { ListQuery, ThirdPartyInput, ThirdPartyPatch } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { z } from 'zod';

export const thirdPartiesRouter = newRouter();
const P = '/api/v1';
const Q = ListQuery.extend({ kind: z.enum(['customer', 'supplier', 'both']).optional() });

defineRoute(thirdPartiesRouter, P, { method: 'get', path: '/third-parties', permission: 'third_parties:read', tag: 'Terceros', summary: 'Listar terceros', query: Q }, async ({ req, query }) =>
  tx(req, async (t) => {
    const where = and(
      query.q ? or(ilike(thirdParties.name, `%${query.q}%`), ilike(thirdParties.taxId, `%${query.q}%`)) : undefined,
      query.kind ? or(eq(thirdParties.kind, query.kind), eq(thirdParties.kind, 'both')) : undefined,
    );
    const data = await t.select().from(thirdParties).where(where).orderBy(thirdParties.name).limit(query.limit).offset(query.offset);
    const [{ total }] = await t.select({ total: count() }).from(thirdParties).where(where);
    return { data, total };
  }),
);

defineRoute(thirdPartiesRouter, P, { method: 'get', path: '/third-parties/:id', permission: 'third_parties:read', tag: 'Terceros', summary: 'Detalle de tercero' }, async ({ req, params }) =>
  tx(req, async (t) => {
    const [row] = await t.select().from(thirdParties).where(eq(thirdParties.id, params.id));
    if (!row) throw notFound('Tercero');
    const balance = await t.execute(sql`SELECT coalesce(sum(total) FILTER (WHERE status = 'issued'), 0)::float AS receivable, count(*)::int AS invoices FROM invoices WHERE customer_id = ${params.id}`);
    return { ...row, ...balance.rows[0] };
  }),
);

defineRoute(thirdPartiesRouter, P, { method: 'post', path: '/third-parties', permission: 'third_parties:write', tag: 'Terceros', summary: 'Crear tercero', body: ThirdPartyInput }, async ({ req, body }) =>
  tx(req, async (t) => {
    const [row] = await t.insert(thirdParties).values({ ...body, tenantId: req.ctx.tenantId, companyId: req.ctx.companyId }).returning();
    await audit(t, req.ctx, 'create', 'third_party', row.id, null, row);
    return row;
  }),
);

defineRoute(thirdPartiesRouter, P, { method: 'patch', path: '/third-parties/:id', permission: 'third_parties:write', tag: 'Terceros', summary: 'Actualizar tercero', body: ThirdPartyPatch }, async ({ req, params, body }) =>
  tx(req, async (t) => {
    const [before] = await t.select().from(thirdParties).where(eq(thirdParties.id, params.id));
    if (!before) throw notFound('Tercero');
    if (Object.keys(body).length === 0) throw badRequest('Envíe al menos un campo para actualizar');
    const [row] = await t.update(thirdParties).set(body).where(eq(thirdParties.id, params.id)).returning();
    await audit(t, req.ctx, 'update', 'third_party', row.id, before, row);
    return row;
  }),
);

