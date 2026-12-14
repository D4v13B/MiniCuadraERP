/**
 * Datos de demo realistas (SPEC-08): ~180 días de ventas que pasan por la lógica REAL de la API
 * (pedido → confirmación → factura con stock y asientos). Se simula el reloj del proceso para fechar
 * cada día; las reglas de negocio no se saltan. Uso: pnpm db:reset && pnpm demo:data
 *
 * La serie tiene tendencia creciente, estacionalidad semanal y ruido con semilla fija (siempre sale igual),
 * reposiciones cada 14 días, un producto que se agota en ~5 días (MON-024, crítico), otro en atención
 * (IMP-300) y facturas vencidas en todos los tramos.
 *
 * Cobros: el MVP no tiene endpoint de pagos (SPEC-00, fuera de alcance). Para que la cartera sea creíble,
 * el script registra cada semana el asiento de cobro por la API (Dr Efectivo / Cr CxC, como contador) y
 * marca esas facturas como `paid` con un UPDATE directo: es la ÚNICA escritura que no pasa por la API.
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
const { closeDb, SEED, withTenantTx, sql } = await import('@cuadra/db');
const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
const started = RealDate.now();

// ───────────────────────────── utilidades ─────────────────────────────
const DAYS = 180; // offsets 179..0 (0 = hoy)
const iso = (offset: number) => new RealDate(RealDate.now() - offset * 864e5).toISOString().slice(0, 10);
const weekdayOf = (offset: number) => new RealDate(`${iso(offset)}T00:00:00Z`).getUTCDay();

/** PRNG con semilla fija (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261214);
/** Muestra de Poisson (Knuth): ruido entero alrededor de la media. */
function poisson(mean: number) {
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L);
  return k - 1;
}

// Tokens: se emiten con el reloj real (offset 0) y se renuevan antes de vencer (TTL de 15 min)
const tokens = new Map<string, { token: string; at: number }>();
async function tokenOf(email: string) {
  const c = tokens.get(email);
  if (c && RealDate.now() - c.at < 10 * 60_000) return c.token;
  const saved = offsetDays;
  offsetDays = 0;
  const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: SEED.password }) });
  offsetDays = saved;
  const token = (await r.json()).accessToken as string;
  tokens.set(email, { token, at: RealDate.now() });
  return token;
}
async function call(email: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${await tokenOf(email)}`, 'X-Company-Id': SEED.companyA },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${j.detail}`);
  return j;
}
const VEND = 'vendedor@demo.pa';
const OPER = 'operador@demo.pa';
const CONT = 'contador@demo.pa';

const customers = (await call(VEND, 'GET', '/third-parties?kind=customer')).data as Array<{ id: string }>;
const products = (await call(VEND, 'GET', '/products')).data as Array<{ id: string; sku: string }>;
const bySku: Record<string, string> = Object.fromEntries(products.map((p) => [p.sku, p.id]));
const stockRows = (await call(OPER, 'GET', '/inventory/stock')).data as Array<{ sku: string; quantity: number }>;

// ───────────────────────────── 1) Demanda diaria (determinista) ─────────────────────────────
/** Demanda media (unidades/día) al final del periodo, costo de compra y cobertura final deseada (días). */
const CATALOG: Record<string, { mean: number; cost?: number; stockable: boolean; endCoverDays?: number }> = {
  'LAP-001': { mean: 0.8, cost: 610, stockable: true, endCoverDays: 40 },
  'MON-024': { mean: 2.2, cost: 112, stockable: true, endCoverDays: 5 }, // se agota en ~5 días → crítico
  'TEC-101': { mean: 5, cost: 18.5, stockable: true, endCoverDays: 35 },
  'IMP-300': { mean: 0.5, cost: 215, stockable: true, endCoverDays: 14 }, // atención
  'SRV-INS': { mean: 1.5, stockable: false },
};
const SKUS = Object.keys(CATALOG).filter((s) => bySku[s]);
const STOCKABLE = SKUS.filter((s) => CATALOG[s].stockable);
/** Domingo..sábado: fin de semana flojo, viernes fuerte. */
const WEEKLY = [0.35, 0.95, 1.0, 1.05, 1.1, 1.3, 0.75];
/** Tendencia: del 55 % al 100 % de la demanda media a lo largo de los 180 días. */
const growth = (offset: number) => 0.55 + 0.45 * ((DAYS - 1 - offset) / (DAYS - 1));

const demand = new Map<number, Record<string, number>>();
for (let off = DAYS - 1; off >= 0; off--) {
  const day: Record<string, number> = {};
  for (const sku of SKUS) day[sku] = poisson(CATALOG[sku].mean * growth(off) * WEEKLY[weekdayOf(off)]);
  demand.set(off, day);
}
/** Demanda de los días fromOff, fromOff−1, …, toOffExclusive+1. */
const demandBetween = (sku: string, fromOff: number, toOffExclusive: number) => {
  let s = 0;
  for (let off = fromOff; off > toOffExclusive; off--) s += demand.get(off)![sku];
  return s;
};

// ───────────────────────────── 2) Plan de reposiciones cada 14 días ─────────────────────────────
const REPLENISH = Array.from({ length: Math.ceil(DAYS / 14) }, (_, k) => DAYS - 1 - 14 * k); // 179, 165, …, 11
const last28 = (sku: string) => demandBetween(sku, 27, -1) / 28; // misma ventana que BR-FC-002
const replenishments = new Map<number, Array<[string, number]>>();
{
  const sim: Record<string, number> = Object.fromEntries(STOCKABLE.map((s) => [s, stockRows.filter((r) => r.sku === s).reduce((a, r) => a + Number(r.quantity), 0)]));
  for (let off = DAYS - 1; off >= 0; off--) {
    const k = REPLENISH.indexOf(off);
    if (k !== -1) {
      const next = REPLENISH[k + 1] ?? -1;
      const buys: Array<[string, number]> = [];
      for (const sku of STOCKABLE) {
        // Stock de seguridad de 10 días; en la última compra, la cobertura final deseada
        const safety = next === -1 ? CATALOG[sku].endCoverDays! * last28(sku) : 10 * CATALOG[sku].mean * growth(off);
        const qty = Math.ceil(demandBetween(sku, off, next) + safety - sim[sku]);
        if (qty > 0) {
          buys.push([sku, qty]);
          sim[sku] += qty;
        }
      }
      replenishments.set(off, buys);
    }
    for (const sku of STOCKABLE) sim[sku] -= demand.get(off)![sku];
  }
}

// ───────────────────────────── 3) Simulación día a día por la API ─────────────────────────────
interface Inv {
  id: string;
  total: number;
  dueDate: string;
}
const invoices: Inv[] = [];
let purchases = 0;
let oc = 200;
for (let off = DAYS - 1; off >= 0; off--) {
  offsetDays = off;
  for (const [sku, qty] of replenishments.get(off) ?? []) {
    await call(OPER, 'POST', '/inventory/movements', { type: 'in', warehouseId: SEED.warehouseA, productId: bySku[sku], quantity: qty, unitCost: CATALOG[sku].cost, reference: `OC-2026-${oc++} TecnoImport` });
    purchases++;
  }
  const lines = Object.entries(demand.get(off)!).filter(([, q]) => q > 0);
  if (!lines.length) continue;
  // 1 a 3 pedidos por día, repartiendo las líneas
  const orders = Math.min(lines.length, 1 + (rand() < 0.5 ? 1 : 0) + (rand() < 0.2 ? 1 : 0));
  for (let k = 0; k < orders; k++) {
    const mine = lines.filter((_, i) => i % orders === k);
    const customer = customers[Math.floor(rand() * customers.length)];
    const o = await call(VEND, 'POST', '/sales/orders', { customerId: customer.id, warehouseId: SEED.warehouseA, lines: mine.map(([sku, quantity]) => ({ productId: bySku[sku], quantity })) });
    await call(VEND, 'POST', `/sales/orders/${o.id}/confirm`);
    const inv = await call(VEND, 'POST', `/sales/orders/${o.id}/invoice`);
    invoices.push({ id: inv.id, total: Number(inv.total), dueDate: inv.dueDate });
  }
}

// ───────────────────────────── 4) Cobros semanales ─────────────────────────────
// La mayoría paga entre 5 días antes y 20 días después del vencimiento; ~10 % no paga (quedan vencidas).
offsetDays = 0;
const todayIso = iso(0);
const offOf = (isoDate: string) => Math.round((RealDate.parse(`${todayIso}T00:00:00Z`) - RealDate.parse(`${isoDate}T00:00:00Z`)) / 864e5);
const byWeek = new Map<number, Inv[]>();
for (const inv of invoices) {
  if (rand() < 0.1) continue;
  const payOff = offOf(inv.dueDate) - (Math.floor(rand() * 26) - 5); // vencimiento − 5 … + 20 días
  if (payOff < 1) continue; // aún no se ha cobrado
  const weekOff = Math.max(1, payOff - (payOff % 7)); // el cobro se registra al cierre de su semana
  byWeek.set(weekOff, [...(byWeek.get(weekOff) ?? []), inv]);
}
let paid = 0;
for (const [weekOff, list] of [...byWeek.entries()].sort((a, b) => b[0] - a[0])) {
  const amount = Math.round(list.reduce((s, i) => s + i.total, 0) * 100) / 100;
  const e = await call(CONT, 'POST', '/accounting/journal-entries', {
    date: iso(weekOff),
    description: `Cobro de ${list.length} facturas de clientes`,
    lines: [
      { accountCode: '1.1.01', debit: amount, description: 'Depósito de cobros' },
      { accountCode: '1.1.03', credit: amount, description: 'Cancelación de cuentas por cobrar' },
    ],
  });
  await call(CONT, 'POST', `/accounting/journal-entries/${e.id}/post`);
  const ids = list.map((i) => i.id);
  await withTenantTx({ tenantId: SEED.tenant, companyId: SEED.companyA }, (t) =>
    t.execute(sql`UPDATE invoices SET status = 'paid' WHERE status = 'issued' AND id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`),
  );
  paid += list.length;
}

// ───────────────────────────── 5) Pedidos abiertos para la demo en vivo ─────────────────────────────
offsetDays = 0;
const open = await call(VEND, 'POST', '/sales/orders', { customerId: customers[1 % customers.length].id, warehouseId: SEED.warehouseA, lines: [{ productId: bySku['MON-024'], quantity: 2 }, { productId: bySku['TEC-101'], quantity: 2 }] });
await call(VEND, 'POST', `/sales/orders/${open.id}/confirm`);
await call(VEND, 'POST', '/sales/orders', { customerId: customers[2 % customers.length].id, warehouseId: SEED.warehouseA, lines: [{ productId: bySku['LAP-001'], quantity: 1 }] });

const secs = Math.round((RealDate.now() - started) / 1000);
console.log(`✓ Demo: ${invoices.length} facturas en ${DAYS} días, ${purchases} compras de reposición, ${paid} facturas cobradas (${invoices.length - paid} pendientes), 1 pedido confirmado y 1 borrador · ${secs} s`);
server.close();
await closeDb();
process.exit(0);
