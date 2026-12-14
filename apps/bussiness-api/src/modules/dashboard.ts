import { sql } from 'drizzle-orm';
import { DateRangeQuery, round2 } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';

export const dashboardRouter = newRouter();
const P = '/api/v1';

defineRoute(dashboardRouter, P, { method: 'get', path: '/reports/sales-summary', permission: 'reports:sales', module: 'sales', tag: 'Reportes', summary: 'Resumen de ventas por día, cliente y producto', query: DateRangeQuery }, async ({ req, query }) =>
  tx(req, async (t) => {
    const from = query.from ?? new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
    const to = query.to ?? new Date().toISOString().slice(0, 10);
    const byDay = await t.execute(sql`
      SELECT d::date::text AS day, coalesce(sum(i.subtotal), 0)::float AS sales, count(i.id)::int AS invoices
      FROM generate_series(${from}::date, ${to}::date, interval '1 day') d LEFT JOIN invoices i ON i.issue_date = d::date AND i.status <> 'void'
      GROUP BY d ORDER BY d`);
    const byCustomer = await t.execute(sql`
      SELECT c.name, sum(i.subtotal)::float AS sales, count(*)::int AS invoices FROM invoices i JOIN third_parties c ON c.id = i.customer_id
      WHERE i.status <> 'void' AND i.issue_date BETWEEN ${from}::date AND ${to}::date GROUP BY c.id ORDER BY sales DESC LIMIT 10`);
    const byProduct = await t.execute(sql`
      SELECT l.description AS name, sum(l.quantity)::float AS quantity, sum(l.line_subtotal)::float AS sales,
             sum(l.line_subtotal - l.quantity * l.unit_cost)::float AS margin
      FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
      WHERE i.status <> 'void' AND i.issue_date BETWEEN ${from}::date AND ${to}::date GROUP BY l.description ORDER BY sales DESC LIMIT 10`);
    const total = round2(byDay.rows.reduce((s, x) => s + Number(x.sales), 0));
    return { from, to, total, byDay: byDay.rows, byCustomer: byCustomer.rows, byProduct: byProduct.rows };
  }),
);

/** SPEC-00 O3 — KPIs de la empresa activa. */
defineRoute(dashboardRouter, P, { method: 'get', path: '/dashboard/kpis', permission: 'dashboard:read', tag: 'Dashboard', summary: 'KPIs de la empresa activa' }, async ({ req }) =>
  tx(req, async (t) => {
    const k = await t.execute(sql`
      SELECT
        (SELECT coalesce(sum(subtotal), 0) FROM invoices WHERE status <> 'void' AND date_trunc('month', issue_date) = date_trunc('month', current_date))::float AS sales_month,
        (SELECT coalesce(sum(subtotal), 0) FROM invoices WHERE status <> 'void' AND date_trunc('month', issue_date) = date_trunc('month', current_date - interval '1 month'))::float AS sales_prev_month,
        (SELECT count(*) FROM invoices WHERE status <> 'void' AND date_trunc('month', issue_date) = date_trunc('month', current_date))::int AS invoices_month,
        (SELECT coalesce(sum(total), 0) FROM invoices WHERE status = 'issued')::float AS receivables,
        (SELECT coalesce(sum(total), 0) FROM invoices WHERE status = 'issued' AND due_date < current_date)::float AS overdue,
        (SELECT coalesce(sum(s.quantity * p.avg_cost), 0) FROM stock_levels s JOIN products p ON p.id = s.product_id)::float AS inventory_value,
        (SELECT count(*) FROM sales_orders WHERE status IN ('draft','confirmed'))::int AS open_orders,
        (SELECT coalesce(sum(subtotal - cost_total), 0) FROM invoices WHERE status <> 'void' AND date_trunc('month', issue_date) = date_trunc('month', current_date))::float AS gross_margin_month`);
    const low = await t.execute(sql`
      SELECT p.sku, p.name, sum(s.quantity)::float AS quantity FROM products p JOIN stock_levels s ON s.product_id = p.id
      WHERE p.is_stockable GROUP BY p.id HAVING sum(s.quantity) < 10 ORDER BY quantity LIMIT 5`);
    const trend = await t.execute(sql`
      SELECT d::date::text AS day, coalesce(sum(i.subtotal), 0)::float AS sales
      FROM generate_series(current_date - 13, current_date, interval '1 day') d LEFT JOIN invoices i ON i.issue_date = d::date AND i.status <> 'void'
      GROUP BY d ORDER BY d`);
    const recent = await t.execute(sql`
      SELECT i.id, i.number, i.issue_date::text, i.total::float, c.name AS customer FROM invoices i JOIN third_parties c ON c.id = i.customer_id
      ORDER BY i.created_at DESC LIMIT 5`);
    return { ...k.rows[0], lowStock: low.rows, salesTrend: trend.rows, recentInvoices: recent.rows };
  }),
);
