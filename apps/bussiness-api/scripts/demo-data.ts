/**
 * Datos de demo realistas: ventas de los últimos 14 días que pasan por la lógica REAL de la API
 * (pedido → confirmación → factura con stock y asientos). Se simula el reloj del proceso para fechar
 * cada día; las reglas de negocio no se saltan. Uso: pnpm db:reset && pnpm demo:data
 */
import type { AddressInfo } from 'node:net';

const RealDate = Date;
let offsetDays = 0;
class ClockDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length) super(...(args as [number]));
    else super(RealDate.now() - offsetDays * 864e5);
  }
  static now() {
    return RealDate.now() - offsetDays * 864e5;
  }
}
globalThis.Date = ClockDate as DateConstructor;

const { createApp } = await import('../src/app.js');
const { closeDb, SEED } = await import('@cuadra/db');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}`, 'X-Company-Id': SEED.companyA }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${j.detail}`);
  return j;
}
const login = async (email: string) =>
  (await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: SEED.password }) })).json()).accessToken as string;

const vendedor = await login('vendedor@demo.pa');
const operador = await login('operador@demo.pa');
const customers = (await call(vendedor, 'GET', '/third-parties?kind=customer')).data as Array<{ id: string; name: string }>;
const products = ((await call(vendedor, 'GET', '/products')).data as Array<{ id: string; sku: string; isStockable: boolean }>);
const bySku = Object.fromEntries(products.map((p) => [p.sku, p.id]));

// Reposición de inventario hace 14 días
offsetDays = 14;
for (const [sku, qty, cost] of [['LAP-001', 10, 610], ['MON-024', 20, 112], ['TEC-101', 40, 18.5]] as const) {
  await call(operador, 'POST', '/inventory/movements', { type: 'in', warehouseId: SEED.warehouseA, productId: bySku[sku], quantity: qty, unitCost: cost, reference: 'OC-2026-118 TecnoImport' });
}

// Patrón determinista de ventas por día
const plan: Array<[number, number, Array<[string, number]>]> = [
  [13, 0, [['LAP-001', 2], ['MON-024', 2]]], [12, 1, [['TEC-101', 10]]], [11, 2, [['IMP-300', 1], ['SRV-INS', 3]]],
  [10, 3, [['MON-024', 4]]], [9, 0, [['TEC-101', 6], ['MON-024', 1]]], [8, 1, [['LAP-001', 1]]], [7, 2, [['LAP-001', 3], ['SRV-INS', 4]]],
  [6, 3, [['TEC-101', 12]]], [5, 0, [['MON-024', 3], ['TEC-101', 3]]], [4, 1, [['LAP-001', 2]]], [3, 2, [['IMP-300', 2]]],
  [2, 3, [['MON-024', 5], ['SRV-INS', 2]]], [1, 0, [['LAP-001', 1], ['TEC-101', 4]]], [0, 1, [['MON-024', 2], ['TEC-101', 5]]],
];
let n = 0;
for (const [days, ci, lines] of plan) {
  offsetDays = days;
  const o = await call(vendedor, 'POST', '/sales/orders', { customerId: customers[ci % customers.length].id, warehouseId: SEED.warehouseA, lines: lines.map(([sku, quantity]) => ({ productId: bySku[sku], quantity })) });
  await call(vendedor, 'POST', `/sales/orders/${o.id}/confirm`);
  await call(vendedor, 'POST', `/sales/orders/${o.id}/invoice`);
  n++;
}
// Pedidos abiertos para la demo en vivo
offsetDays = 0;
const open = await call(vendedor, 'POST', '/sales/orders', { customerId: customers[0].id, warehouseId: SEED.warehouseA, lines: [{ productId: bySku['MON-024'], quantity: 2 }, { productId: bySku['TEC-101'], quantity: 2 }] });
await call(vendedor, 'POST', `/sales/orders/${open.id}/confirm`);
await call(vendedor, 'POST', '/sales/orders', { customerId: customers[2].id, warehouseId: SEED.warehouseA, lines: [{ productId: bySku['LAP-001'], quantity: 1 }] });

console.log(`✓ Demo: ${n} facturas en 14 días, 1 pedido confirmado listo para facturar y 1 borrador`);
server.close();
await closeDb();
process.exit(0);
