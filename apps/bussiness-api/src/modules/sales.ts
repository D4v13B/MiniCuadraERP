import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { ListQuery, SalesOrderInput, calcLine, round2 } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx, type RequestContext } from '../lib/context.js';
import type { Tx } from '@cuadra/db';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { applyMovement } from '../services/inventory.js';
import { postEntry } from '../services/posting.js';
import { addDays, n, today } from '../lib/num.js';
import { sendMail } from '../lib/mailer.js';

export const salesRouter = newRouter();
const P = '/api/v1';
const OrderStatus = z.enum(['draft', 'confirmed', 'invoiced', 'cancelled']);

async function loadOrder(t: Tx, id: string, lock = false) {
  const o = lock
    ? await t.execute(sql`SELECT * FROM sales_orders WHERE id = ${id} FOR UPDATE`)
    : await t.execute(sql`SELECT o.*, c.name AS customer_name FROM sales_orders o JOIN third_parties c ON c.id = o.customer_id WHERE o.id = ${id}`);
  const order = o.rows[0] as Record<string, unknown> | undefined;
  if (!order) throw notFound('Pedido');
  const lines = await t.execute(sql`
    SELECT l.*, l.quantity::float AS qty, p.name AS product_name, p.sku, p.is_stockable
    FROM sales_order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = ${id} ORDER BY p.sku`);
  return { ...order, lines: lines.rows } as Record<string, unknown> & { lines: Record<string, unknown>[] };
}

function present(o: Record<string, unknown>) {
  const num = (k: string) => (o[k] === undefined ? undefined : n(o[k]));
  return { ...o, subtotal: num('subtotal'), tax: num('tax'), total: num('total') };
}

defineRoute(salesRouter, P, { method: 'get', path: '/sales/orders', permission: 'sales:order:read', module: 'sales', tag: 'Ventas', summary: 'Listar pedidos', query: ListQuery.extend({ status: OrderStatus.optional() }) }, async ({ req, query }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT o.id, o.status, o.created_at, o.subtotal::float, o.tax::float, o.total::float, c.name AS customer_name, i.number AS invoice_number
      FROM sales_orders o JOIN third_parties c ON c.id = o.customer_id LEFT JOIN invoices i ON i.order_id = o.id
      WHERE (${query.status ?? null}::text IS NULL OR o.status = ${query.status ?? null}::text)
        AND (${query.q ?? null}::text IS NULL OR c.name ILIKE '%' || ${query.q ?? null}::text || '%')
      ORDER BY o.created_at DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { data: r.rows };
  }),
);

defineRoute(salesRouter, P, { method: 'get', path: '/sales/orders/:id', permission: 'sales:order:read', module: 'sales', tag: 'Ventas', summary: 'Detalle de pedido' }, async ({ req, params }) =>
  tx(req, async (t) => present(await loadOrder(t, params.id))),
);

type OrderBody = z.infer<typeof SalesOrderInput>;

/** Valida cliente/bodega/productos y calcula líneas y totales en el servidor (BR-SALES-004). */
async function computeOrder(t: Tx, body: OrderBody) {
  const c = await t.execute(sql`SELECT id, kind FROM third_parties WHERE id = ${body.customerId}`);
  if (!c.rowCount) throw notFound('Cliente');
  if (c.rows[0].kind === 'supplier') throw badRequest('El tercero es solo proveedor');
  const w = await t.execute(sql`SELECT id FROM warehouses WHERE id = ${body.warehouseId}`);
  if (!w.rowCount) throw notFound('Bodega');

  const lines = [];
  for (const l of body.lines) {
    const p = await t.execute(sql`SELECT id, unit_price, tax_rate FROM products WHERE id = ${l.productId}`);
    if (!p.rowCount) throw notFound(`Producto ${l.productId}`);
    const price = l.unitPrice ?? n(p.rows[0].unit_price);
    const rate = n(p.rows[0].tax_rate);
    lines.push({ ...l, unitPrice: price, taxRate: rate, ...calcLine(l.quantity, price, rate) });
  }
  const subtotal = round2(lines.reduce((a, l) => a + l.subtotal, 0));
  const tax = round2(lines.reduce((a, l) => a + l.tax, 0));
  return { lines, subtotal, tax, total: round2(subtotal + tax) };
}

async function insertLines(t: Tx, ctx: RequestContext, orderId: string, lines: Awaited<ReturnType<typeof computeOrder>>['lines']) {
  for (const l of lines) {
    await t.execute(sql`
      INSERT INTO sales_order_lines (tenant_id, company_id, order_id, product_id, quantity, unit_price, tax_rate, line_subtotal, line_tax)
      VALUES (${ctx.tenantId}, ${ctx.companyId}, ${orderId}, ${l.productId}, ${l.quantity}, ${l.unitPrice}, ${l.taxRate}, ${l.subtotal}, ${l.tax})`);
  }
}

defineRoute(salesRouter, P, { method: 'post', path: '/sales/orders', permission: 'sales:order:write', module: 'sales', tag: 'Ventas', summary: 'Crear pedido en borrador', body: SalesOrderInput }, async ({ req, body }) =>
  tx(req, async (t) => {
    const { lines, subtotal, tax, total } = await computeOrder(t, body);
    const o = await t.execute(sql`
      INSERT INTO sales_orders (tenant_id, company_id, customer_id, warehouse_id, notes, subtotal, tax, total, created_by)
      VALUES (${req.ctx.tenantId}, ${req.ctx.companyId}, ${body.customerId}, ${body.warehouseId}, ${body.notes ?? null}, ${subtotal}, ${tax}, ${total}, ${req.ctx.userId})
      RETURNING id`);
    const id = o.rows[0].id as string;
    await insertLines(t, req.ctx, id, lines);
    const order = present(await loadOrder(t, id));
    await audit(t, req.ctx, 'create', 'sales_order', id, null, { subtotal, tax, lines: lines.length });
    return order;
  }),
);

// BR-SALES-006: solo un borrador es editable; las líneas se reemplazan y los totales se recalculan en el servidor.
defineRoute(salesRouter, P, { method: 'patch', path: '/sales/orders/:id', permission: 'sales:order:write', module: 'sales', tag: 'Ventas', summary: 'Editar pedido en borrador', body: SalesOrderInput }, async ({ req, params, body }) =>
  tx(req, async (t) => {
    const prev = await loadOrder(t, params.id, true);
    if (prev.status !== 'draft') throw conflict('invalid_state', `Solo se puede editar un pedido en borrador (estado actual: "${prev.status}")`);
    const { lines, subtotal, tax, total } = await computeOrder(t, body);
    await t.execute(sql`
      UPDATE sales_orders SET customer_id = ${body.customerId}, warehouse_id = ${body.warehouseId}, notes = ${body.notes ?? null},
        subtotal = ${subtotal}, tax = ${tax}, total = ${total}
      WHERE id = ${params.id}`);
    await t.execute(sql`DELETE FROM sales_order_lines WHERE order_id = ${params.id}`);
    await insertLines(t, req.ctx, params.id, lines);
    await audit(t, req.ctx, 'update', 'sales_order', params.id,
      {
        customerId: prev.customer_id, warehouseId: prev.warehouse_id, notes: prev.notes ?? null, total: n(prev.total),
        lines: prev.lines.map((l) => ({ productId: l.product_id, quantity: n(l.quantity), unitPrice: n(l.unit_price) })),
      },
      {
        customerId: body.customerId, warehouseId: body.warehouseId, notes: body.notes ?? null, total,
        lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice })),
      });
    return present(await loadOrder(t, params.id));
  }),
);

async function transition(req: { ctx: RequestContext }, t: Tx, id: string, from: string[], to: string) {
  const o = await loadOrder(t, id, true);
  if (!from.includes(String(o.status))) throw conflict('invalid_state', `No se puede pasar de "${o.status}" a "${to}"`);
  await t.execute(sql`UPDATE sales_orders SET status = ${to} WHERE id = ${id}`);
  await audit(t, req.ctx, to === 'cancelled' ? 'cancel' : 'confirm', 'sales_order', id, { status: o.status }, { status: to });
  return present(await loadOrder(t, id));
}

// BR-SALES-001
defineRoute(salesRouter, P, { method: 'post', path: '/sales/orders/:id/confirm', permission: 'sales:order:write', module: 'sales', tag: 'Ventas', summary: 'Confirmar pedido', status: 200 }, async ({ req, params }) =>
  tx(req, (t) => transition(req, t, params.id, ['draft'], 'confirmed')),
);
defineRoute(salesRouter, P, { method: 'post', path: '/sales/orders/:id/cancel', permission: 'sales:order:write', module: 'sales', tag: 'Ventas', summary: 'Cancelar pedido', status: 200 }, async ({ req, params }) =>
  tx(req, (t) => transition(req, t, params.id, ['draft', 'confirmed'], 'cancelled')),
);

/**
 * BR-SALES-002/003/005 + BR-ACC-004: factura, descarga de inventario y asientos en UNA transacción.
 */
defineRoute(salesRouter, P, { method: 'post', path: '/sales/orders/:id/invoice', permission: 'sales:invoice:create', module: 'sales', tag: 'Ventas', summary: 'Facturar pedido confirmado' }, async ({ req, params }) =>
  tx(req, async (t) => {
    const ctx = req.ctx;
    // Orden de bloqueo uniforme: companies → sales_orders → products → stock_levels
    await t.execute(sql`SELECT id FROM companies WHERE id = ${ctx.companyId} FOR UPDATE`);
    const order = (await loadOrder(t, params.id, true)) as Record<string, unknown> & { lines: Record<string, unknown>[] };
    if (order.status !== 'confirmed') throw conflict('invalid_state', `Solo se facturan pedidos confirmados (estado actual: ${order.status})`);

    // Consecutivo sin huecos: bloqueo de la fila de la empresa
    const co = await t.execute(sql`SELECT invoice_prefix, next_invoice_number FROM companies WHERE id = ${ctx.companyId} FOR UPDATE`);
    const seq = Number(co.rows[0].next_invoice_number);
    const number = `${co.rows[0].invoice_prefix}-${String(seq).padStart(6, '0')}`;
    const cust = await t.execute(sql`SELECT payment_terms_days, name, email FROM third_parties WHERE id = ${order.customer_id as string}`);
    const issue = today();
    const due = addDays(issue, Number(cust.rows[0].payment_terms_days));

    const inv = await t.execute(sql`
      INSERT INTO invoices (tenant_id, company_id, order_id, customer_id, number, issue_date, due_date, subtotal, tax, total, created_by)
      VALUES (${ctx.tenantId}, ${ctx.companyId}, ${params.id}, ${order.customer_id as string}, ${number}, ${issue}, ${due}, ${order.subtotal as string}, ${order.tax as string}, ${order.total as string}, ${ctx.userId})
      RETURNING id`);
    const invoiceId = inv.rows[0].id as string;

    let costTotal = 0;
    for (const l of order.lines) {
      let unitCost = 0;
      if (l.is_stockable) {
        const mv = await applyMovement(t, ctx, { type: 'sale', warehouseId: order.warehouse_id as string, productId: l.product_id as string, delta: -Number(l.qty), reference: number, sourceId: invoiceId });
        unitCost = mv.unitCost;
        costTotal += mv.value;
      }
      await t.execute(sql`
        INSERT INTO invoice_lines (tenant_id, company_id, invoice_id, product_id, description, quantity, unit_price, tax_rate, line_subtotal, line_tax, unit_cost)
        VALUES (${ctx.tenantId}, ${ctx.companyId}, ${invoiceId}, ${l.product_id as string}, ${l.product_name as string}, ${l.qty as number}, ${l.unit_price as string}, ${l.tax_rate as string}, ${l.line_subtotal as string}, ${l.line_tax as string}, ${unitCost})`);
    }
    costTotal = round2(costTotal);

    const total = n(order.total);
    const subtotal = n(order.subtotal);
    const tax = n(order.tax);
    const lines = [
      { role: 'AR' as const, debit: total, description: `Factura ${number}` },
      { role: 'REVENUE' as const, credit: subtotal },
      { role: 'TAX_PAYABLE' as const, credit: tax },
      { role: 'COGS' as const, debit: costTotal },
      { role: 'INVENTORY' as const, credit: costTotal },
    ];
    // Un pedido de total 0 (p. ej. obsequio de servicio) no genera asiento
    const entry = total === 0 && costTotal === 0 ? null : await postEntry(t, ctx, { date: issue, description: `Factura ${number} — ${cust.rows[0].name}`, source: 'invoice', sourceId: invoiceId, lines });

    await t.execute(sql`UPDATE invoices SET journal_entry_id = ${entry?.id ?? null}, cost_total = ${costTotal} WHERE id = ${invoiceId}`);
    await t.execute(sql`UPDATE sales_orders SET status = 'invoiced' WHERE id = ${params.id}`);
    await t.execute(sql`UPDATE companies SET next_invoice_number = next_invoice_number + 1 WHERE id = ${ctx.companyId}`);
    await audit(t, ctx, 'invoice', 'invoice', invoiceId, { orderStatus: 'confirmed' }, { number, total, costTotal, journalEntryId: entry?.id ?? null });
    return { id: invoiceId, number, issueDate: issue, dueDate: due, subtotal, tax, total, costTotal, journalEntry: entry };
  }),
);

defineRoute(salesRouter, P, { method: 'get', path: '/invoices', permission: 'sales:invoice:read', module: 'sales', tag: 'Ventas', summary: 'Listar facturas', query: ListQuery.extend({ customerId: z.string().uuid().optional() }) }, async ({ req, query }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT i.id, i.number, i.issue_date::text, i.due_date::text, i.subtotal::float, i.tax::float, i.total::float, i.status, c.name AS customer_name, i.customer_id
      FROM invoices i JOIN third_parties c ON c.id = i.customer_id
      WHERE (${query.customerId ?? null}::uuid IS NULL OR i.customer_id = ${query.customerId ?? null}::uuid)
        AND (${query.q ?? null}::text IS NULL OR c.name ILIKE '%' || ${query.q ?? null}::text || '%' OR i.number ILIKE '%' || ${query.q ?? null}::text || '%')
      ORDER BY i.created_at DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { data: r.rows };
  }),
);

async function loadInvoice(t: Tx, id: string) {
  const r = await t.execute(sql`
    SELECT i.*, i.issue_date::text AS issue_date, i.due_date::text AS due_date, i.subtotal::float AS subtotal, i.tax::float AS tax, i.total::float AS total, i.cost_total::float AS cost_total,
           c.name AS customer_name, c.email AS customer_email, c.tax_id AS customer_tax_id, co.name AS company_name, co.tax_id AS company_tax_id
    FROM invoices i JOIN third_parties c ON c.id = i.customer_id JOIN companies co ON co.id = i.company_id WHERE i.id = ${id}`);
  if (!r.rowCount) throw notFound('Factura');
  const lines = await t.execute(sql`SELECT description, quantity::float, unit_price::float, tax_rate::float, line_subtotal::float, line_tax::float FROM invoice_lines WHERE invoice_id = ${id}`);
  return { ...r.rows[0], lines: lines.rows } as Record<string, unknown> & { lines: Record<string, unknown>[] };
}

defineRoute(salesRouter, P, { method: 'get', path: '/invoices/:id', permission: 'sales:invoice:read', module: 'sales', tag: 'Ventas', summary: 'Detalle de factura' }, async ({ req, params }) =>
  tx(req, (t) => loadInvoice(t, params.id)),
);

defineRoute(salesRouter, P, { method: 'post', path: '/invoices/:id/send', permission: 'sales:invoice:create', module: 'sales', tag: 'Ventas', summary: 'Enviar factura por correo', status: 200 }, async ({ req, params }) =>
  tx(req, async (t) => {
    const inv = await loadInvoice(t, params.id);
    if (!inv.customer_email) throw badRequest('El cliente no tiene email');
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
    const money = (v: unknown) => `$${Number(v).toFixed(2)}`;
    const rows = inv.lines.map((l) => `<tr><td>${esc(l.description)}</td><td align="right">${l.quantity}</td><td align="right">${money(l.unit_price)}</td><td align="right">${money(l.line_subtotal)}</td></tr>`).join('');
    await sendMail(
      String(inv.customer_email),
      `Factura ${inv.number} — ${inv.company_name}`,
      `<h2>${esc(inv.company_name)}</h2><p>Factura <b>${inv.number}</b> · Emisión ${inv.issue_date} · Vence ${inv.due_date}</p>
       <table border="1" cellpadding="6" cellspacing="0"><tr><th>Descripción</th><th>Cant.</th><th>Precio</th><th>Subtotal</th></tr>${rows}</table>
       <p>Subtotal ${money(inv.subtotal)} · ITBMS ${money(inv.tax)} · <b>Total ${money(inv.total)}</b></p>`,
    );
    await audit(t, req.ctx, 'send', 'invoice', params.id, null, { to: inv.customer_email });
    return { sent: true, to: inv.customer_email };
  }),
);
