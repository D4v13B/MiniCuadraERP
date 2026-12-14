/**
 * SPEC-08 — Integración de /reports/forecast/* con permisos y RLS (BR-FC-001..004).
 * Requiere la BD de pruebas sembrada (pnpm db:reset). El cálculo puro se prueba en forecast.unit.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '@cuadra/db';
import { as, SEED } from './helpers.js';

afterAll(closeDb);

type S = Awaited<ReturnType<typeof as>>;
let admin: S, adminB: S, contador: S, vendedor: S, operador: S, vendedorB: S;
const uniq = () => Math.random().toString(36).slice(2, 8).toUpperCase();

async function newProduct(price = 20) {
  const sku = `FC-${uniq()}`;
  const p = await admin.post('/api/v1/products', { sku, name: `Producto predicción ${sku}`, unitPrice: price, taxRate: 0.07 });
  expect(p.status).toBe(201);
  return p.body as { id: string; sku: string };
}

async function move(productId: string, type: 'in' | 'out', quantity: number) {
  const r = await operador.post('/api/v1/inventory/movements', { type, warehouseId: SEED.warehouseA, productId, quantity, ...(type === 'in' ? { unitCost: 5 } : {}) });
  expect(r.status).toBe(201);
}

async function stockout(s: S) {
  const r = await s.get('/api/v1/reports/forecast/stockout');
  expect(r.status).toBe(200);
  return r.body as { items: Array<{ productId: string; stock: number; avgDailyConsumption: number; coverageDays: number | null; stockoutDate: string | null; reorderQty: number; status: string }> };
}

/** Factura hoy un pedido de 1 unidad para un cliente nuevo con el plazo dado → vence en `terms` días. */
async function invoiceWithTerms(terms: number, total = { price: 100 }) {
  const c = await vendedor.post('/api/v1/third-parties', { name: `Cliente plazo ${terms} ${uniq()}`, kind: 'customer', paymentTermsDays: terms });
  expect(c.status).toBe(201);
  const p = await newProduct(total.price);
  await move(p.id, 'in', 5);
  const o = await vendedor.post('/api/v1/sales/orders', { customerId: c.body.id, warehouseId: SEED.warehouseA, lines: [{ productId: p.id, quantity: 1 }] });
  expect(o.status).toBe(201);
  expect((await vendedor.post(`/api/v1/sales/orders/${o.body.id}/confirm`)).status).toBe(200);
  const inv = await vendedor.post(`/api/v1/sales/orders/${o.body.id}/invoice`);
  expect(inv.status).toBe(201);
  return { ...(inv.body as { id: string; total: number; dueDate: string }), productId: p.id };
}

beforeAll(async () => {
  [admin, contador, vendedor, operador] = await Promise.all(['admin@demo.pa', 'contador@demo.pa', 'vendedor@demo.pa', 'operador@demo.pa'].map((e) => as(e)));
  adminB = await as('admin@demo.pa', SEED.companyB);
  vendedorB = await as('vendedor.b@demo.pa', SEED.companyB);
});

describe('Predicciones de ventas (BR-FC-001)', () => {
  it('AC-FC-001 forma de la respuesta con horizonte por defecto 30', async () => {
    const r = await vendedor.get('/api/v1/reports/forecast/sales');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ horizon: 30, productId: null, metric: 'amount', method: 'linear_trend_weekday', confidence: 0.8 });
    expect(r.body.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.body.history.length).toBeGreaterThan(0);
    expect(r.body.history.at(-1).date).toBe(r.body.asOf);
    if (r.body.insufficientData) {
      expect(r.body.forecast).toEqual([]);
    } else {
      expect(r.body.forecast).toHaveLength(30);
      for (const p of r.body.forecast) {
        expect(p.low).toBeLessThanOrEqual(p.value);
        expect(p.value).toBeLessThanOrEqual(p.high);
        expect(p.low).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('AC-FC-001 horizon=45 → 400 validation_error; 60 y 90 se aceptan', async () => {
    const bad = await vendedor.get('/api/v1/reports/forecast/sales?horizon=45');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('validation_error');
    expect((await vendedor.get('/api/v1/reports/forecast/sales?horizon=60')).body.horizon).toBe(60);
    expect((await vendedor.get('/api/v1/reports/forecast/sales?horizon=90')).body.horizon).toBe(90);
  });

  it('AC-FC-001 con productId la métrica es "quantity" (unidades)', async () => {
    const p = await newProduct(10);
    const r = await vendedor.get(`/api/v1/reports/forecast/sales?productId=${p.id}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ productId: p.id, metric: 'quantity', insufficientData: true });
  });
});

describe('Quiebre de stock (BR-FC-002)', () => {
  it('AC-FC-002 stock 6 y 35 u de salida en 28 días → cobertura 4.8, crítico, reponer 21', async () => {
    const p = await newProduct();
    await move(p.id, 'in', 41);
    await move(p.id, 'out', 35);
    const item = (await stockout(operador)).items.find((x) => x.productId === p.id)!;
    expect(item).toMatchObject({ stock: 6, avgDailyConsumption: 1.25, coverageDays: 4.8, reorderQty: 21, status: 'critical' });
    expect(item.stockoutDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('AC-FC-002 stock 0 → crítico; cobertura entre 7 y 21 → warning; sin salidas → ok sin fecha', async () => {
    const zero = await newProduct();
    const warn = await newProduct();
    await move(warn.id, 'in', 38);
    await move(warn.id, 'out', 28); // stock 10, consumo 1/día → 10 días
    const idle = await newProduct();
    await move(idle.id, 'in', 15);
    const items = (await stockout(operador)).items;
    expect(items.find((x) => x.productId === zero.id)).toMatchObject({ stock: 0, status: 'critical' });
    expect(items.find((x) => x.productId === warn.id)).toMatchObject({ coverageDays: 10, status: 'warning', reorderQty: 11 });
    expect(items.find((x) => x.productId === idle.id)).toMatchObject({ status: 'ok', coverageDays: null, stockoutDate: null, reorderQty: 0 });
  });

  it('las ventas facturadas cuentan como salidas', async () => {
    const inv = await invoiceWithTerms(30);
    // El producto de la factura vendió 1 de 5 → stock 4, consumo 1/28 ≈ 0,04
    const item = (await stockout(operador)).items.find((x) => x.productId === inv.productId);
    expect(item).toMatchObject({ stock: 4, avgDailyConsumption: 0.04, coverageDays: 112, status: 'ok' });
  });

  it('ordena por cobertura ascendente con null al final', async () => {
    const items = (await stockout(operador)).items;
    const cov = items.map((x) => x.coverageDays);
    const firstNull = cov.indexOf(null);
    const numeric = (firstNull === -1 ? cov : cov.slice(0, firstNull)) as number[];
    expect(numeric).toEqual([...numeric].sort((a, b) => a - b));
    if (firstNull !== -1) expect(cov.slice(firstNull).every((c) => c === null)).toBe(true);
  });
});

describe('Cobranza esperada (BR-FC-003)', () => {
  it('AC-FC-003 facturas por vencer caen en su semana con 0,90 y la de 70 días en beyond', async () => {
    const before = (await contador.get('/api/v1/reports/forecast/cashflow')).body;
    const in3 = await invoiceWithTerms(3);
    const in20 = await invoiceWithTerms(20);
    const in70 = await invoiceWithTerms(70);
    const r = await contador.get('/api/v1/reports/forecast/cashflow');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estimated: true, note: 'estimado: no hay registro de pagos' });
    expect(r.body.probabilityTable).toEqual([
      { fromDays: 0, toDays: 30, probability: 0.9 },
      { fromDays: 31, toDays: 60, probability: 0.7 },
      { fromDays: 61, toDays: 90, probability: 0.5 },
      { fromDays: 91, toDays: null, probability: 0.25 },
    ]);
    expect(r.body.weeks).toHaveLength(8);
    expect(r.body.weeks[0].count - before.weeks[0].count).toBe(1);
    expect(r.body.weeks[0].expected - before.weeks[0].expected).toBeCloseTo(in3.total * 0.9, 1);
    expect(r.body.weeks[2].count - before.weeks[2].count).toBe(1);
    expect(r.body.weeks[2].expected - before.weeks[2].expected).toBeCloseTo(in20.total * 0.9, 1);
    expect(r.body.beyond.count - before.beyond.count).toBe(1);
    expect(r.body.beyond.amount - before.beyond.amount).toBeCloseTo(in70.total, 1);
    expect(r.body.overdue.buckets.map((b: { range: string }) => b.range)).toEqual(['1-30', '31-60', '61-90', '90+']);
  });
});

describe('Permisos y aislamiento (BR-FC-004)', () => {
  it('AC-FC-004 el operador (sin reports:sales) recibe 403 en ventas; sin reports:read, 403 en cobranza', async () => {
    const r = await operador.get('/api/v1/reports/forecast/sales');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('forbidden');
    expect((await operador.get('/api/v1/reports/forecast/cashflow')).status).toBe(403);
    expect((await vendedor.get('/api/v1/reports/forecast/cashflow')).status).toBe(403);
  });

  it('AC-FC-004 la empresa B no ve productos de A en quiebre de stock', async () => {
    const p = await newProduct();
    await move(p.id, 'in', 3);
    const b = await stockout(vendedorB);
    expect(b.items.some((x) => x.productId === p.id)).toBe(false);
    expect((await stockout(operador)).items.some((x) => x.productId === p.id)).toBe(true);
  });

  it('AC-FC-004 un productId de la empresa A pedido desde B → 404', async () => {
    const p = await newProduct();
    const r = await vendedorB.get(`/api/v1/reports/forecast/sales?productId=${p.id}`);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('not_found');
  });

  it('AC-FC-004 las facturas de A no cambian las ventas ni la cobranza de B', async () => {
    const salesB = (await vendedorB.get('/api/v1/reports/forecast/sales')).body;
    const cashB = (await adminB.get('/api/v1/reports/forecast/cashflow')).body;
    await invoiceWithTerms(10);
    const salesB2 = (await vendedorB.get('/api/v1/reports/forecast/sales')).body;
    const cashB2 = (await adminB.get('/api/v1/reports/forecast/cashflow')).body;
    expect(salesB2.history).toEqual(salesB.history);
    expect(cashB2.totals).toEqual(cashB.totals);
  });
});
