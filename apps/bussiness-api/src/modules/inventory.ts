import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { InventoryMovementInput, ListQuery, round2 } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import { audit } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';
import { applyMovement } from '../services/inventory.js';
import { postEntry } from '../services/posting.js';
import { today } from '../lib/num.js';

export const inventoryRouter = newRouter();
const P = '/api/v1';

defineRoute(inventoryRouter, P, { method: 'get', path: '/warehouses', permission: 'inventory:read', module: 'inventory', tag: 'Inventario', summary: 'Listar bodegas' }, async ({ req }) =>
  tx(req, async (t) => ({ data: (await t.execute(sql`SELECT w.id, w.name, b.name AS branch FROM warehouses w JOIN branches b ON b.id = w.branch_id ORDER BY w.name`)).rows })),
);

defineRoute(
  inventoryRouter,
  P,
  { method: 'get', path: '/inventory/stock', permission: 'inventory:read', module: 'inventory', tag: 'Inventario', summary: 'Existencias por bodega con costo y valor', query: z.object({ productId: z.string().uuid().optional(), warehouseId: z.string().uuid().optional(), q: z.string().optional() }) },
  async ({ req, query }) =>
    tx(req, async (t) => {
      const r = await t.execute(sql`
        SELECT p.id AS product_id, p.sku, p.name, w.id AS warehouse_id, w.name AS warehouse,
               s.quantity::float AS quantity, p.avg_cost::float AS avg_cost, round(s.quantity * p.avg_cost, 2)::float AS value
        FROM stock_levels s JOIN products p ON p.id = s.product_id JOIN warehouses w ON w.id = s.warehouse_id
        WHERE (${query.productId ?? null}::uuid IS NULL OR p.id = ${query.productId ?? null}::uuid)
          AND (${query.warehouseId ?? null}::uuid IS NULL OR w.id = ${query.warehouseId ?? null}::uuid)
          AND (${query.q ?? null}::text IS NULL OR p.name ILIKE '%' || ${query.q ?? null}::text || '%' OR p.sku ILIKE '%' || ${query.q ?? null}::text || '%')
        ORDER BY p.sku`);
      return { data: r.rows };
    }),
);

defineRoute(inventoryRouter, P, { method: 'get', path: '/inventory/movements', permission: 'inventory:read', module: 'inventory', tag: 'Inventario', summary: 'Kardex de movimientos', query: ListQuery.extend({ productId: z.string().uuid().optional() }) }, async ({ req, query }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT m.id, m.created_at, m.type, m.quantity::float AS quantity, m.unit_cost::float AS unit_cost, m.reference, p.sku, p.name AS product, w.name AS warehouse
      FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN warehouses w ON w.id = m.warehouse_id
      WHERE (${query.productId ?? null}::uuid IS NULL OR m.product_id = ${query.productId ?? null}::uuid)
      ORDER BY m.created_at DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { data: r.rows };
  }),
);

/** BR-INV-001..004 — entradas, salidas y ajustes con su asiento contable. */
defineRoute(inventoryRouter, P, { method: 'post', path: '/inventory/movements', permission: 'inventory:write', module: 'inventory', tag: 'Inventario', summary: 'Registrar entrada, salida o ajuste', body: InventoryMovementInput }, async ({ req, body }) =>
  tx(req, async (t) => {
    // Orden de bloqueo uniforme (companies → products → stock_levels), igual que la facturación: evita deadlocks
    await t.execute(sql`SELECT id FROM companies WHERE id = app_company_id() FOR UPDATE`);
    if (body.type !== 'adjust' && body.quantity < 0) throw badRequest('Para entradas y salidas la cantidad debe ser positiva');
    if (body.type === 'in' && body.unitCost === undefined) throw badRequest('Las entradas requieren unitCost');
    const delta = body.type === 'out' ? -body.quantity : body.quantity;
    const mv = await applyMovement(t, req.ctx, { type: body.type, warehouseId: body.warehouseId, productId: body.productId, delta, unitCost: delta > 0 ? body.unitCost : undefined, reference: body.reference });
    const value = round2(Math.abs(delta) * mv.unitCost);
    let entry: { id: string; number: number } | null = null;
    if (value > 0) {
      const desc = `${body.type === 'in' ? 'Entrada' : body.type === 'out' ? 'Salida' : 'Ajuste'} de inventario — ${mv.productName}${body.reference ? ` (${body.reference})` : ''}`;
      const lines =
        body.type === 'in'
          ? [{ role: 'INVENTORY' as const, debit: value }, { role: 'AP' as const, credit: value }]
          : delta > 0
            ? [{ role: 'INVENTORY' as const, debit: value }, { role: 'INV_ADJUST' as const, credit: value }]
            : [{ role: 'INV_ADJUST' as const, debit: value }, { role: 'INVENTORY' as const, credit: value }];
      entry = await postEntry(t, req.ctx, { date: today(), description: desc, source: 'inventory', sourceId: mv.movementId, lines });
    }
    await audit(t, req.ctx, body.type, 'stock_movement', mv.movementId, null, { ...body, unitCost: mv.unitCost, journalEntryId: entry?.id });
    const stock = await t.execute(sql`SELECT quantity::float AS quantity FROM stock_levels WHERE warehouse_id = ${body.warehouseId} AND product_id = ${body.productId}`);
    const p = await t.execute(sql`SELECT avg_cost::float AS avg_cost FROM products WHERE id = ${body.productId}`);
    return { movementId: mv.movementId, quantity: stock.rows[0].quantity, avgCost: p.rows[0].avg_cost, journalEntry: entry };
  }),
);

defineRoute(inventoryRouter, P, { method: 'get', path: '/reports/inventory-valuation', permission: 'inventory:read', module: 'inventory', tag: 'Reportes', summary: 'Inventario valorizado' }, async ({ req }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT p.sku, p.name, sum(s.quantity)::float AS quantity, p.avg_cost::float AS avg_cost, round(sum(s.quantity) * p.avg_cost, 2)::float AS value
      FROM products p JOIN stock_levels s ON s.product_id = p.id GROUP BY p.id ORDER BY value DESC`);
    const total = round2(r.rows.reduce((a, x) => a + Number(x.value), 0));
    return { data: r.rows, total };
  }),
);
