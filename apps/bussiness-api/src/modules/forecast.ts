import { sql } from 'drizzle-orm';
import { ForecastQuery } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import { notFound } from '../lib/errors.js';
import { today } from '../lib/num.js';
import {
  LEAD_TIME_DAYS,
  SAFETY_DAYS,
  SALES_HISTORY_DAYS,
  STOCKOUT_WINDOW_DAYS,
  addDaysIso,
  forecastCashflow,
  forecastSales,
  forecastStockout,
} from '../services/forecast.js';

/** SPEC-08 — Predicciones operativas. Cálculo determinista en services/forecast.ts; aquí solo se consulta (RLS vía tx). */
export const forecastRouter = newRouter();
const P = '/api/v1';

// BR-FC-001 / BR-FC-004
defineRoute(
  forecastRouter,
  P,
  { method: 'get', path: '/reports/forecast/sales', permission: 'reports:sales', module: 'sales', tag: 'Reportes', summary: 'Proyección de ventas o demanda con banda de confianza del 80 %', query: ForecastQuery },
  async ({ req, query }) =>
    tx(req, async (t) => {
      const asOf = today();
      const from = addDaysIso(asOf, -SALES_HISTORY_DAYS);
      const productId = query.productId ?? null;
      let rows: Array<Record<string, unknown>>;
      if (productId) {
        // Un producto de otra empresa no es visible por RLS → 404
        const p = await t.execute(sql`SELECT id FROM products WHERE id = ${productId}`);
        if (!p.rowCount) throw notFound('Producto');
        const r = await t.execute(sql`
          SELECT d::date::text AS date, coalesce(s.value, 0)::float AS value
          FROM generate_series(${from}::date, ${asOf}::date, interval '1 day') d
          LEFT JOIN (
            SELECT i.issue_date, sum(l.quantity) AS value
            FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
            WHERE l.product_id = ${productId} AND i.status IN ('issued', 'paid') AND i.issue_date BETWEEN ${from}::date AND ${asOf}::date
            GROUP BY i.issue_date
          ) s ON s.issue_date = d::date
          ORDER BY d`);
        rows = r.rows;
      } else {
        const r = await t.execute(sql`
          SELECT d::date::text AS date, coalesce(s.value, 0)::float AS value
          FROM generate_series(${from}::date, ${asOf}::date, interval '1 day') d
          LEFT JOIN (
            SELECT issue_date, sum(subtotal) AS value FROM invoices
            WHERE status IN ('issued', 'paid') AND issue_date BETWEEN ${from}::date AND ${asOf}::date
            GROUP BY issue_date
          ) s ON s.issue_date = d::date
          ORDER BY d`);
        rows = r.rows;
      }
      const history = rows.map((x) => ({ date: String(x.date), value: Number(x.value) }));
      const f = forecastSales(history, query.horizon, asOf);
      return {
        horizon: query.horizon,
        productId,
        metric: productId ? 'quantity' : 'amount',
        method: 'linear_trend_weekday',
        confidence: 0.8,
        asOf,
        insufficientData: f.insufficientData,
        history: f.history,
        forecast: f.forecast,
        totals: f.totals,
      };
    }),
);

// BR-FC-002 / BR-FC-004
defineRoute(
  forecastRouter,
  P,
  { method: 'get', path: '/reports/forecast/stockout', permission: 'inventory:read', module: 'inventory', tag: 'Reportes', summary: 'Riesgo de quiebre de stock y cantidad sugerida de reposición' },
  async ({ req }) =>
    tx(req, async (t) => {
      const asOf = today();
      const from = addDaysIso(asOf, -(STOCKOUT_WINDOW_DAYS - 1));
      // Salidas = movimientos 'out' y 'sale' (cantidad negativa). La fecha de negocio de una venta es la
      // fecha de emisión de su factura; la de los demás movimientos, su created_at.
      const r = await t.execute(sql`
        SELECT p.id AS product_id, p.sku, p.name,
          coalesce((SELECT sum(s.quantity) FROM stock_levels s WHERE s.product_id = p.id), 0)::float AS stock,
          coalesce((
            SELECT -sum(m.quantity) FROM stock_movements m
            LEFT JOIN invoices i ON m.type = 'sale' AND i.id = m.source_id
            WHERE m.product_id = p.id AND m.type IN ('out', 'sale') AND m.quantity < 0
              AND coalesce(i.issue_date, m.created_at::date) BETWEEN ${from}::date AND ${asOf}::date
          ), 0)::float AS outflow
        FROM products p WHERE p.is_stockable`);
      const items = forecastStockout(
        r.rows.map((x) => ({ productId: String(x.product_id), sku: String(x.sku), name: String(x.name), stock: Number(x.stock), outflow: Number(x.outflow) })),
        asOf,
      );
      return { asOf, windowDays: STOCKOUT_WINDOW_DAYS, leadTimeDays: LEAD_TIME_DAYS, safetyDays: SAFETY_DAYS, items };
    }),
);

// BR-FC-003 / BR-FC-004
defineRoute(
  forecastRouter,
  P,
  { method: 'get', path: '/reports/forecast/cashflow', permission: 'reports:read', module: 'sales', tag: 'Reportes', summary: 'Cobranza esperada por semana (estimado: no hay registro de pagos)' },
  async ({ req }) =>
    tx(req, async (t) => {
      const asOf = today();
      const r = await t.execute(sql`SELECT total::float AS total, due_date::text AS due_date FROM invoices WHERE status = 'issued'`);
      return forecastCashflow(
        r.rows.map((x) => ({ total: Number(x.total), dueDate: String(x.due_date) })),
        asOf,
      );
    }),
);
