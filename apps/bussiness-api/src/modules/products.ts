import { and, eq, ilike, or, count, sql } from 'drizzle-orm';
import { products } from '@cuadra/db';
import { ListQuery, ProductInput, ProductPatch } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';

export const productsRouter = newRouter();
const P = '/api/v1';

const stockSql = sql<number>`coalesce((SELECT sum(quantity) FROM stock_levels s WHERE s.product_id = ${products.id}), 0)::float`;

defineRoute(productsRouter, P, { method: 'get', path: '/products', permission: 'products:read', tag: 'Productos', summary: 'Listar productos con existencias', query: ListQuery }, async ({ req, query }) =>
  tx(req, async (t) => {
    const where = query.q ? or(ilike(products.name, `%${query.q}%`), ilike(products.sku, `%${query.q}%`)) : undefined;
    const data = await t.select({ ...cols(), stock: stockSql }).from(products).where(where).orderBy(products.sku).limit(query.limit).offset(query.offset);
    const [{ total }] = await t.select({ total: count() }).from(products).where(where);
    return { data, total };
  }),
);

defineRoute(productsRouter, P, { method: 'get', path: '/products/:id', permission: 'products:read', tag: 'Productos', summary: 'Detalle de producto' }, async ({ req, params }) =>
  tx(req, async (t) => {
    const [row] = await t.select({ ...cols(), stock: stockSql }).from(products).where(eq(products.id, params.id));
    if (!row) throw notFound('Producto');
    return row;
  }),
);

defineRoute(productsRouter, P, { method: 'post', path: '/products', permission: 'products:write', tag: 'Productos', summary: 'Crear producto', body: ProductInput }, async ({ req, body }) =>
  tx(req, async (t) => {
    const [row] = await t
      .insert(products)
      .values({ tenantId: req.ctx.tenantId, companyId: req.ctx.companyId, sku: body.sku, name: body.name, unitPrice: String(body.unitPrice), taxRate: String(body.taxRate), isStockable: body.isStockable, avgCost: '0' })
      .returning();
    await audit(t, req.ctx, 'create', 'product', row.id, null, row);
    return row;
  }),
);

defineRoute(productsRouter, P, { method: 'patch', path: '/products/:id', permission: 'products:write', tag: 'Productos', summary: 'Actualizar producto', body: ProductPatch }, async ({ req, params, body }) =>
  tx(req, async (t) => {
    const [before] = await t.select().from(products).where(eq(products.id, params.id));
    if (!before) throw notFound('Producto');
    if (Object.keys(body).length === 0) throw badRequest('Envíe al menos un campo para actualizar');
    const patch: Record<string, unknown> = { ...body };
    if (body.unitPrice !== undefined) patch.unitPrice = String(body.unitPrice);
    if (body.taxRate !== undefined) patch.taxRate = String(body.taxRate);
    const [row] = await t.update(products).set(patch).where(and(eq(products.id, params.id))).returning();
    await audit(t, req.ctx, 'update', 'product', row.id, before, row);
    return row;
  }),
);

function cols() {
  return {
    id: products.id,
    sku: products.sku,
    name: products.name,
    unitPrice: sql<number>`${products.unitPrice}::float`,
    taxRate: sql<number>`${products.taxRate}::float`,
    avgCost: sql<number>`${products.avgCost}::float`,
    isStockable: products.isStockable,
  };
}
