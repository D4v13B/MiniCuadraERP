import { sql } from 'drizzle-orm';
import type { Tx } from '@cuadra/db';
import { round2, weightedAverageCost } from '@cuadra/shared';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import type { RequestContext } from '../lib/context.js';
import { n } from '../lib/num.js';

export interface MovementInput {
  type: 'in' | 'out' | 'adjust' | 'sale';
  warehouseId: string;
  productId: string;
  /** Con signo: positiva entra, negativa sale. */
  delta: number;
  unitCost?: number;
  reference?: string | null;
  sourceId?: string | null;
}

/**
 * Aplica un movimiento de inventario con bloqueo de fila.
 * BR-INV-001 (sin negativos), BR-INV-002 (inmutable), BR-INV-003 (costo promedio).
 * Devuelve el costo unitario usado y el valor del movimiento.
 */
export async function applyMovement(t: Tx, ctx: RequestContext, m: MovementInput) {
  const p = await t.execute(sql`SELECT id, name, avg_cost, is_stockable FROM products WHERE id = ${m.productId} FOR UPDATE`);
  const product = p.rows[0] as { id: string; name: string; avg_cost: string; is_stockable: boolean } | undefined;
  if (!product) throw notFound('Producto');
  if (!product.is_stockable) throw badRequest(`"${product.name}" no es inventariable`);
  const w = await t.execute(sql`SELECT id FROM warehouses WHERE id = ${m.warehouseId}`);
  if (!w.rowCount) throw notFound('Bodega');

  await t.execute(sql`
    INSERT INTO stock_levels (tenant_id, company_id, warehouse_id, product_id, quantity)
    VALUES (${ctx.tenantId}, ${ctx.companyId}, ${m.warehouseId}, ${m.productId}, 0)
    ON CONFLICT (warehouse_id, product_id) DO NOTHING`);
  const s = await t.execute(sql`SELECT quantity FROM stock_levels WHERE warehouse_id = ${m.warehouseId} AND product_id = ${m.productId} FOR UPDATE`);
  const current = n(s.rows[0].quantity);
  if (current + m.delta < 0) {
    throw conflict('insufficient_stock', `Existencias insuficientes de "${product.name}": disponible ${current}, requerido ${Math.abs(m.delta)}`);
  }

  const avg = n(product.avg_cost);
  let unitCost = avg;
  if (m.delta > 0 && m.unitCost !== undefined) {
    unitCost = m.unitCost;
    const tot = await t.execute(sql`SELECT coalesce(sum(quantity), 0) AS q FROM stock_levels WHERE product_id = ${m.productId}`);
    const newAvg = weightedAverageCost(n(tot.rows[0].q), avg, m.delta, m.unitCost);
    await t.execute(sql`UPDATE products SET avg_cost = ${newAvg} WHERE id = ${m.productId}`);
  }

  await t.execute(sql`UPDATE stock_levels SET quantity = quantity + ${m.delta} WHERE warehouse_id = ${m.warehouseId} AND product_id = ${m.productId}`);
  const mv = await t.execute(sql`
    INSERT INTO stock_movements (tenant_id, company_id, warehouse_id, product_id, type, quantity, unit_cost, reference, source_id, created_by)
    VALUES (${ctx.tenantId}, ${ctx.companyId}, ${m.warehouseId}, ${m.productId}, ${m.type}, ${m.delta}, ${unitCost}, ${m.reference ?? null}, ${m.sourceId ?? null}, ${ctx.userId})
    RETURNING id`);
  return { movementId: mv.rows[0].id as string, unitCost, value: round2(Math.abs(m.delta) * unitCost), productName: product.name };
}
