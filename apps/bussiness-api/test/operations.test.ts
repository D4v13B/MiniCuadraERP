import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '@cuadra/db';
import { as, SEED } from './helpers.js';

afterAll(closeDb);

type S = Awaited<ReturnType<typeof as>>;
let admin: S, contador: S, vendedor: S, operador: S;
const uniq = () => Math.random().toString(36).slice(2, 8).toUpperCase();

async function newProduct(price: number, cost: number, qty: number) {
  const sku = `T-${uniq()}`;
  const p = await admin.post('/api/v1/products', { sku, name: `Producto prueba ${sku}`, unitPrice: price, taxRate: 0.07 });
  expect(p.status).toBe(201);
  if (qty > 0) {
    const m = await operador.post('/api/v1/inventory/movements', { type: 'in', warehouseId: SEED.warehouseA, productId: p.body.id, quantity: qty, unitCost: cost });
    expect(m.status).toBe(201);
  }
  return p.body as { id: string; sku: string };
}

async function customer() {
  const c = await vendedor.get('/api/v1/third-parties?kind=customer&limit=1');
  return c.body.data[0] as { id: string; payment_terms_days?: number; paymentTermsDays: number };
}

beforeAll(async () => {
  [admin, contador, vendedor, operador] = await Promise.all(['admin@demo.pa', 'contador@demo.pa', 'vendedor@demo.pa', 'operador@demo.pa'].map((e) => as(e)));
});

describe('Inventario (INV)', () => {
  it('AC-INV-001 entrada con costo promedio y asiento Dr Inventario / Cr CxP', async () => {
    const p = await newProduct(20, 5, 10);
    const r = await operador.post('/api/v1/inventory/movements', { type: 'in', warehouseId: SEED.warehouseA, productId: p.id, quantity: 10, unitCost: 7, reference: 'OC-77' });
    expect(r.status).toBe(201);
    expect(r.body.quantity).toBe(20);
    expect(r.body.avgCost).toBe(6);
    const e = await contador.get(`/api/v1/accounting/journal-entries/${r.body.journalEntry.id}`);
    expect(e.body.status).toBe('posted');
    expect(e.body.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: '1.1.05', debit: 70, credit: 0 }),
        expect.objectContaining({ code: '2.1.01', debit: 0, credit: 70 }),
      ]),
    );
  });

  it('AC-INV-002 no se permite stock negativo', async () => {
    const p = await newProduct(10, 2, 3);
    const r = await operador.post('/api/v1/inventory/movements', { type: 'out', warehouseId: SEED.warehouseA, productId: p.id, quantity: 5 });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('insufficient_stock');
    const s = await operador.get(`/api/v1/inventory/stock?productId=${p.id}`);
    expect(s.body.data[0].quantity).toBe(3);
  });

  it('BR-INV-004 ajuste negativo genera Dr Ajustes / Cr Inventario', async () => {
    const p = await newProduct(10, 4, 5);
    const r = await operador.post('/api/v1/inventory/movements', { type: 'adjust', warehouseId: SEED.warehouseA, productId: p.id, quantity: -2, reference: 'Merma' });
    expect(r.status).toBe(201);
    const e = await contador.get(`/api/v1/accounting/journal-entries/${r.body.journalEntry.id}`);
    expect(e.body.lines).toEqual(expect.arrayContaining([expect.objectContaining({ code: '5.2.05', debit: 8 }), expect.objectContaining({ code: '1.1.05', credit: 8 })]));
  });

  it('el vendedor no puede mover inventario (403)', async () => {
    const r = await vendedor.post('/api/v1/inventory/movements', { type: 'out', warehouseId: SEED.warehouseA, productId: SEED.warehouseA, quantity: 1 });
    expect(r.status).toBe(403);
  });
});

describe('Ventas y facturación (SALES)', () => {
  it('AC-SALES-001 pedido con 2 líneas → confirmado con ITBMS 7 %', async () => {
    const a = await newProduct(100, 60, 10);
    const b = await newProduct(10, 5, 10);
    const c = await customer();
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 3 }] });
    expect(o.status).toBe(201);
    expect(o.body).toMatchObject({ status: 'draft', subtotal: 130, tax: 9.1, total: 139.1 });
    const conf = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    expect(conf.status).toBe(200);
    expect(conf.body.status).toBe('confirmed');
  });

  it('AC-SALES-002 + AC-SALES-006 facturación integrada: número, stock, asientos, vencimiento y auditoría', async () => {
    const p = await newProduct(100, 60, 10);
    const c = await customer();
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 2 }] });
    await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    const inv = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`);
    expect(inv.status).toBe(201);
    expect(inv.body.number).toMatch(/^FA-A-\d{6}$/);
    expect(inv.body).toMatchObject({ subtotal: 200, tax: 14, total: 214, costTotal: 120 });

    // AC-SALES-006: vencimiento = emisión + plazo del cliente
    const due = new Date(`${inv.body.issueDate}T00:00:00Z`);
    due.setUTCDate(due.getUTCDate() + c.paymentTermsDays);
    expect(inv.body.dueDate).toBe(due.toISOString().slice(0, 10));

    const stock = await vendedor.get(`/api/v1/inventory/stock?productId=${p.id}`);
    expect(stock.body.data[0].quantity).toBe(8);

    const e = await contador.get(`/api/v1/accounting/journal-entries/${inv.body.journalEntry.id}`);
    expect(e.body.status).toBe('posted');
    const byCode = Object.fromEntries(e.body.lines.map((l: { code: string; debit: number; credit: number }) => [l.code, l]));
    expect(byCode['1.1.03']).toMatchObject({ debit: 214 });
    expect(byCode['4.1.01']).toMatchObject({ credit: 200 });
    expect(byCode['2.1.04']).toMatchObject({ credit: 14 });
    expect(byCode['5.1.01']).toMatchObject({ debit: 120 });
    expect(byCode['1.1.05']).toMatchObject({ credit: 120 });

    const order = await vendedor.get(`/api/v1/sales/orders/${o.body.id}`);
    expect(order.body.status).toBe('invoiced');

    const audit = await admin.get('/api/v1/audit-log?entity=invoice&limit=5');
    expect(audit.body.data.some((a: { entity_id?: string; entityId?: string }) => (a.entityId ?? a.entity_id) === inv.body.id)).toBe(true);

    const aging = await contador.get('/api/v1/reports/receivables-aging');
    const row = aging.body.data.find((x: { customer_id: string }) => x.customer_id === c.id);
    expect(row.current).toBeGreaterThanOrEqual(214); // emitida hoy ⇒ aún no vence
  });

  it('AC-SALES-003 atomicidad: sin stock no se crea factura y el consecutivo no avanza', async () => {
    const p = await newProduct(50, 20, 1);
    const c = await customer();
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 5 }] });
    await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    const before = (await vendedor.get('/api/v1/invoices?limit=1')).body.data[0]?.number;
    const inv = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`);
    expect(inv.status).toBe(409);
    expect(inv.body.code).toBe('insufficient_stock');
    const after = (await vendedor.get('/api/v1/invoices?limit=1')).body.data[0]?.number;
    expect(after).toBe(before);
    expect((await vendedor.get(`/api/v1/sales/orders/${o.body.id}`)).body.status).toBe('confirmed');
    expect((await vendedor.get(`/api/v1/inventory/stock?productId=${p.id}`)).body.data[0].quantity).toBe(1);
    // el siguiente número sigue siendo consecutivo
    const ok = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
    await vendedor.post(`/api/v1/sales/orders/${ok.body.id}/confirm`);
    const inv2 = await vendedor.post(`/api/v1/sales/orders/${ok.body.id}/invoice`);
    const seq = (n?: string) => Number(n?.split('-').pop() ?? 0);
    expect(seq(inv2.body.number)).toBe(seq(before) + 1);
  });

  it('AC-SALES-004 no se factura un pedido en borrador', async () => {
    const p = await newProduct(10, 5, 5);
    const c = await customer();
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
    const r = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('invalid_state');
  });

  it('AC-SALES-005 cancelación permitida en confirmado y prohibida en facturado', async () => {
    const p = await newProduct(10, 5, 5);
    const c = await customer();
    const o1 = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
    await vendedor.post(`/api/v1/sales/orders/${o1.body.id}/confirm`);
    expect((await vendedor.post(`/api/v1/sales/orders/${o1.body.id}/cancel`)).body.status).toBe('cancelled');
    const o2 = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
    await vendedor.post(`/api/v1/sales/orders/${o2.body.id}/confirm`);
    await vendedor.post(`/api/v1/sales/orders/${o2.body.id}/invoice`);
    const r = await vendedor.post(`/api/v1/sales/orders/${o2.body.id}/cancel`);
    expect(r.status).toBe(409);
  });

  it('AC-SALES-007 edición de borrador: reemplaza líneas, recalcula, audita y bloquea otros estados', async () => {
    const a = await newProduct(100, 50, 0);
    const b = await newProduct(20, 10, 0);
    const c = await customer();
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: a.id, quantity: 1 }] });
    expect(o.body.total).toBe(107);

    // El total enviado por el cliente se ignora: lo calcula el servidor (BR-SALES-006)
    const e = await vendedor.patch(`/api/v1/sales/orders/${o.body.id}`, {
      customerId: c.id, warehouseId: SEED.warehouseA, notes: 'Editado',
      lines: [{ productId: a.id, quantity: 2 }, { productId: b.id, quantity: 3, unitPrice: 15 }], total: 1,
    });
    expect(e.status).toBe(200);
    expect(e.body.status).toBe('draft');
    expect(e.body.notes).toBe('Editado');
    expect(e.body.lines).toHaveLength(2);
    expect(e.body.subtotal).toBe(245);
    expect(e.body.tax).toBe(17.15);
    expect(e.body.total).toBe(262.15);

    const audit = await admin.get('/api/v1/audit-log?entity=sales_order&limit=20');
    const row = audit.body.data.find((x: { action: string; entityId?: string; entity_id?: string }) => x.action === 'update' && (x.entityId ?? x.entity_id) === o.body.id);
    expect(row).toBeTruthy();
    expect(row.before.total).toBe(107);
    expect(row.after.total).toBe(262.15);
    expect(row.after.notes).toBe('Editado');
    expect(row.after.lines).toEqual([{ productId: a.id, quantity: 2, unitPrice: 100 }, { productId: b.id, quantity: 3, unitPrice: 15 }]);
    expect(row.before.lines).toEqual([{ productId: a.id, quantity: 1, unitPrice: 100 }]);

    // Otra empresa: RLS → 404
    const otra = await as('vendedor.b@demo.pa', SEED.companyB);
    const x = await otra.patch(`/api/v1/sales/orders/${o.body.id}`, { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: a.id, quantity: 1 }] });
    expect(x.status).toBe(404);

    // Confirmado y cancelado: 409
    const body = { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: a.id, quantity: 1 }] };
    await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    const r1 = await vendedor.patch(`/api/v1/sales/orders/${o.body.id}`, body);
    expect(r1.status).toBe(409);
    expect(r1.body.code).toBe('invalid_state');
    await vendedor.post(`/api/v1/sales/orders/${o.body.id}/cancel`);
    expect((await vendedor.patch(`/api/v1/sales/orders/${o.body.id}`, body)).status).toBe(409);
    expect((await vendedor.get(`/api/v1/sales/orders/${o.body.id}`)).body.total).toBe(262.15);

    // Facturado: 409
    const s = await newProduct(10, 5, 5);
    const fb = { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: s.id, quantity: 1 }] };
    const f = await vendedor.post('/api/v1/sales/orders', fb);
    await vendedor.post(`/api/v1/sales/orders/${f.body.id}/confirm`);
    expect((await vendedor.post(`/api/v1/sales/orders/${f.body.id}/invoice`)).status).toBe(201);
    expect((await vendedor.get(`/api/v1/sales/orders/${f.body.id}`)).body.status).toBe('invoiced');
    const r3 = await vendedor.patch(`/api/v1/sales/orders/${f.body.id}`, fb);
    expect(r3.status).toBe(409);
    expect(r3.body.code).toBe('invalid_state');
  });
});

describe('Contabilidad (ACC)', () => {
  const lines = (d: number, c: number) => [
    { accountCode: '5.2.01', debit: d },
    { accountCode: '1.1.01', credit: c },
  ];

  it('AC-ACC-001 asiento descuadrado → 422', async () => {
    const r = await contador.post('/api/v1/accounting/journal-entries', { date: new Date().toISOString().slice(0, 10), description: 'Pago descuadrado', lines: lines(100, 90) });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('unbalanced_entry');
  });

  it('AC-RBAC-001 el vendedor no postea asientos', async () => {
    const d = await contador.post('/api/v1/accounting/journal-entries', { date: new Date().toISOString().slice(0, 10), description: 'Gasto papelería', lines: lines(15, 15) });
    expect(d.status).toBe(201);
    const r = await vendedor.post(`/api/v1/accounting/journal-entries/${d.body.id}/post`);
    expect(r.status).toBe(403);
  });

  it('AC-ACC-002 + AC-ACC-005 postear, no repostear y reversar', async () => {
    const d = await contador.post('/api/v1/accounting/journal-entries', { date: new Date().toISOString().slice(0, 10), description: 'Gasto de mensajería', lines: lines(25, 25) });
    const p = await contador.post(`/api/v1/accounting/journal-entries/${d.body.id}/post`);
    expect(p.status).toBe(200);
    expect(p.body.status).toBe('posted');
    expect(p.body.number).toBeGreaterThan(0);
    expect((await contador.post(`/api/v1/accounting/journal-entries/${d.body.id}/post`)).body.code).toBe('invalid_state');
    const rev = await contador.post(`/api/v1/accounting/journal-entries/${d.body.id}/reverse`);
    expect(rev.status).toBe(201);
    expect(rev.body.reversal_of).toBe(d.body.id);
    expect(rev.body.lines).toEqual(expect.arrayContaining([expect.objectContaining({ code: '5.2.01', credit: 25 }), expect.objectContaining({ code: '1.1.01', debit: 25 })]));
    expect((await contador.post(`/api/v1/accounting/journal-entries/${d.body.id}/reverse`)).status).toBe(409);
  });

  it('AC-ACC-003 no se postea en un periodo cerrado', async () => {
    const periods = (await contador.get('/api/v1/accounting/periods')).body.data as Array<{ id: string; year: number; month: number }>;
    const feb = periods.find((x) => x.month === 2)!;
    const c = await contador.post(`/api/v1/accounting/periods/${feb.id}/close`);
    expect([200, 409]).toContain(c.status); // idempotente entre corridas
    const date = `${feb.year}-02-15`;
    const d = await contador.post('/api/v1/accounting/journal-entries', { date, description: 'Ajuste tardío', lines: lines(5, 5) });
    const r = await contador.post(`/api/v1/accounting/journal-entries/${d.body.id}/post`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('period_closed');
  });

  it('AC-ACC-004 balance de prueba y estado de situación cuadran', async () => {
    const tb = await contador.get('/api/v1/reports/trial-balance');
    expect(tb.status).toBe(200);
    expect(tb.body.totals.balanced).toBe(true);
    const bs = await contador.get('/api/v1/reports/balance-sheet');
    expect(bs.body.totals.balanced).toBe(true);
    const is = await contador.get('/api/v1/reports/income-statement');
    expect(is.body.totalIncome).toBeGreaterThan(0);
  });

  it('cuenta de agrupación no admite movimientos', async () => {
    const r = await contador.post('/api/v1/accounting/journal-entries', { date: new Date().toISOString().slice(0, 10), description: 'Cuenta madre', lines: [{ accountCode: '1', debit: 1 }, { accountCode: '1.1.01', credit: 1 }] });
    expect(r.status).toBe(400);
  });
});

describe('Reportes y dashboard', () => {
  it('dashboard KPIs para cualquier rol', async () => {
    const r = await operador.get('/api/v1/dashboard/kpis');
    expect(r.status).toBe(200);
    expect(r.body).toHaveProperty('inventory_value');
    expect(r.body.salesTrend).toHaveLength(14);
  });

  it('el vendedor ve el resumen de ventas pero no reportes financieros', async () => {
    expect((await vendedor.get('/api/v1/reports/sales-summary')).status).toBe(200);
    expect((await vendedor.get('/api/v1/reports/trial-balance')).status).toBe(403);
  });

  it('inventario valorizado', async () => {
    const r = await contador.get('/api/v1/reports/inventory-valuation');
    expect(r.body.total).toBeGreaterThan(0);
  });
});

describe('Correo (SMTP)', () => {
  it('envía la factura al email del cliente (Mailpit)', async () => {
    const p = await newProduct(30, 10, 5);
    const c = (await vendedor.get('/api/v1/third-parties?q=Ferreter')).body.data[0];
    const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
    await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    const inv = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`);
    const r = await vendedor.post(`/api/v1/invoices/${inv.body.id}/send`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ sent: true, to: 'compras@ferreistmo.pa' });
    const mail = await fetch(`http://${process.env.SMTP_HOST ?? 'localhost'}:${process.env.MAILPIT_UI_PORT ?? 8026}/api/v1/search?query=${encodeURIComponent(inv.body.number)}`).then((x) => x.json());
    expect(mail.messages_count ?? mail.total).toBeGreaterThan(0);
  });
});

describe('Correcciones de la revisión del PR #15', () => {
  it('no se reversan asientos automáticos (BR-ACC-002)', async () => {
    const auto = (await contador.get('/api/v1/accounting/journal-entries?source=invoice&limit=1')).body.data[0];
    const r = await contador.post(`/api/v1/accounting/journal-entries/${auto.id}/reverse`);
    expect(r.status).toBe(409);
  });

  it('movimientos e facturación concurrentes no generan deadlock', async () => {
    const p = await newProduct(10, 5, 20);
    const c = await customer();
    const orders = await Promise.all([1, 2, 3].map(() => vendedor.post('/api/v1/sales/orders', { customerId: c.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] })));
    for (const o of orders) await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`);
    const results = await Promise.all([
      ...orders.map((o) => vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`)),
      operador.post('/api/v1/inventory/movements', { type: 'in', warehouseId: SEED.warehouseA, productId: p.id, quantity: 5, unitCost: 6 }),
      operador.post('/api/v1/inventory/movements', { type: 'out', warehouseId: SEED.warehouseA, productId: p.id, quantity: 2 }),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const nums = results.slice(0, 3).map((r) => Number(r.body.number.split('-').pop())).sort((a, b) => a - b);
    expect(nums[1] - nums[0]).toBe(1);
    expect(nums[2] - nums[1]).toBe(1);
    expect((await operador.get(`/api/v1/inventory/stock?productId=${p.id}`)).body.data[0].quantity).toBe(20);
  });
});
