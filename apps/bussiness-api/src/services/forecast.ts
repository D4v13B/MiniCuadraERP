/**
 * Predicciones operativas (SPEC-08). Funciones PURAS: no tocan la BD, reciben series ya consultadas
 * y devuelven el resultado listo para la respuesta de la API. Se prueban sin BD (test/forecast.unit.test.ts).
 */
import { round2 } from '@cuadra/shared';

export const FORECAST_HORIZONS = [30, 60, 90] as const;
export type ForecastHorizon = (typeof FORECAST_HORIZONS)[number];
/** Ventana de historia de ventas (propuesta de SPEC-08, `TBD` en BR-FC-001). */
export const SALES_HISTORY_DAYS = 180;
/** Historia mínima: días con ventas > 0 por debajo de los cuales no se proyecta (propuesta de SPEC-08). */
export const MIN_SALES_DAYS = 14;
/** z de la banda de confianza del 80 % (BR-FC-001). */
export const Z80 = 1.28;

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Días entre dos fechas ISO (b − a). */
export function diffDaysIso(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

const weekday = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).getUTCDay();
const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;

// ─────────────────────────────── BR-FC-001 Ventas / demanda ───────────────────────────────

export interface DailyPoint {
  date: string;
  value: number;
}

export interface ForecastPoint {
  date: string;
  value: number;
  low: number;
  high: number;
}

export interface SalesForecastResult {
  insufficientData: boolean;
  /** Puntos con ventas > 0 en la historia. */
  salesDays: number;
  history: DailyPoint[];
  forecast: ForecastPoint[];
  totals: { value: number; low: number; high: number };
  /** Parámetros del modelo (para pruebas y diagnóstico; la ruta no los expone). */
  model: { intercept: number; slope: number; weekdayFactors: number[]; sigma: number };
}

/** Mínimos cuadrados ŷ(t) = a + b·t con t = 0..n-1. */
export function linearRegression(y: readonly number[]): { a: number; b: number } {
  const n = y.length;
  if (n === 0) return { a: 0, b: 0 };
  if (n === 1) return { a: y[0], b: 0 };
  const tMean = (n - 1) / 2;
  const yMean = y.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let t = 0; t < n; t++) {
    num += (t - tMean) * (y[t] - yMean);
    den += (t - tMean) ** 2;
  }
  const b = den === 0 ? 0 : num / den;
  return { a: yMean - b * tMean, b };
}

/**
 * BR-FC-001. `history` debe ser diaria y contigua (los días sin ventas con 0) y terminar en `asOf`.
 * La proyección empieza en `asOf + 1`.
 */
export function forecastSales(history: readonly DailyPoint[], horizon: number, asOf: string): SalesForecastResult {
  const y = history.map((p) => p.value);
  const salesDays = y.filter((v) => v > 0).length;
  const hist = history.map((p) => ({ date: p.date, value: round2(p.value) }));
  const empty: SalesForecastResult = {
    insufficientData: true,
    salesDays,
    history: hist,
    forecast: [],
    totals: { value: 0, low: 0, high: 0 },
    model: { intercept: 0, slope: 0, weekdayFactors: [1, 1, 1, 1, 1, 1, 1], sigma: 0 },
  };
  if (salesDays < MIN_SALES_DAYS) return empty;

  // (1) Tendencia lineal
  const { a, b } = linearRegression(y);
  const trend = (t: number) => a + b * t;

  // (2) Factor por día de la semana: promedio de y/ŷ (solo donde ŷ > 0), normalizado a promedio 1
  const sums = new Array<number>(7).fill(0);
  const counts = new Array<number>(7).fill(0);
  history.forEach((p, t) => {
    const yh = trend(t);
    if (yh > 0) {
      const d = weekday(p.date);
      sums[d] += p.value / yh;
      counts[d]++;
    }
  });
  const raw = sums.map((s, d) => (counts[d] ? s / counts[d] : 1));
  const mean = raw.reduce((s, v) => s + v, 0) / 7;
  const factors = mean > 0 ? raw.map((f) => f / mean) : raw.map(() => 1);

  // σ de los residuos y − ŷ·f_d (desviación estándar poblacional)
  const residuals = history.map((p, t) => p.value - trend(t) * factors[weekday(p.date)]);
  const rMean = residuals.reduce((s, v) => s + v, 0) / residuals.length;
  const sigma = Math.sqrt(residuals.reduce((s, r) => s + (r - rMean) ** 2, 0) / residuals.length);
  const band = Z80 * sigma;

  // (3) Proyección p(t) = max(0, ŷ(t)·f_d) y (4) banda p ± 1,28·σ con límite inferior en 0
  const n = history.length;
  const forecast: ForecastPoint[] = [];
  let tv = 0;
  let tl = 0;
  let th = 0;
  for (let k = 1; k <= horizon; k++) {
    const date = addDaysIso(asOf, k);
    const p = Math.max(0, trend(n - 1 + k) * factors[weekday(date)]);
    const low = Math.max(0, p - band);
    const high = p + band;
    tv += p;
    tl += low;
    th += high;
    forecast.push({ date, value: round2(p), low: round2(low), high: round2(high) });
  }
  return {
    insufficientData: false,
    salesDays,
    history: hist,
    forecast,
    totals: { value: round2(tv), low: round2(tl), high: round2(th) },
    model: { intercept: a, slope: b, weekdayFactors: factors, sigma },
  };
}

// ─────────────────────────────── BR-FC-002 Quiebre de stock ───────────────────────────────

export const STOCKOUT_WINDOW_DAYS = 28;
export const LEAD_TIME_DAYS = 14;
export const SAFETY_DAYS = 7;

export type StockStatus = 'critical' | 'warning' | 'ok';

export interface StockInput {
  productId: string;
  sku: string;
  name: string;
  /** Stock total de la empresa (todas las bodegas). */
  stock: number;
  /** Unidades que salieron en los últimos 28 días (positivo). */
  outflow: number;
}

export interface StockoutItem {
  productId: string;
  sku: string;
  name: string;
  stock: number;
  avgDailyConsumption: number;
  coverageDays: number | null;
  stockoutDate: string | null;
  reorderQty: number;
  status: StockStatus;
}

export function stockoutItem(p: StockInput, asOf: string): StockoutItem {
  const consumption = Math.max(0, p.outflow) / STOCKOUT_WINDOW_DAYS;
  const coverage = consumption > 0 ? Math.max(0, p.stock) / consumption : null;
  // ⌈consumo·(lead time + seguridad) − stock⌉; el épsilon evita que 21.0000001 se vuelva 22
  const need = consumption * (LEAD_TIME_DAYS + SAFETY_DAYS) - p.stock;
  const reorderQty = need > 1e-9 ? Math.ceil(need - 1e-9) : 0;
  let status: StockStatus = 'ok';
  if (p.stock <= 0 || (coverage !== null && coverage < SAFETY_DAYS)) status = 'critical';
  else if (coverage !== null && coverage < LEAD_TIME_DAYS + SAFETY_DAYS) status = 'warning';
  return {
    productId: p.productId,
    sku: p.sku,
    name: p.name,
    stock: p.stock,
    avgDailyConsumption: round2(consumption),
    coverageDays: coverage === null ? null : round1(coverage),
    stockoutDate: coverage === null ? null : addDaysIso(asOf, Math.floor(coverage)),
    reorderQty,
    status,
  };
}

const STATUS_RANK: Record<StockStatus, number> = { critical: 0, warning: 1, ok: 2 };

/** BR-FC-002. Ordena por cobertura ascendente; `null` al final (los críticos sin consumo primero). */
export function forecastStockout(products: readonly StockInput[], asOf: string): StockoutItem[] {
  return products
    .map((p) => stockoutItem(p, asOf))
    .sort((x, y) => {
      if (x.coverageDays === null && y.coverageDays === null) return STATUS_RANK[x.status] - STATUS_RANK[y.status] || x.sku.localeCompare(y.sku);
      if (x.coverageDays === null) return 1;
      if (y.coverageDays === null) return -1;
      return x.coverageDays - y.coverageDays || x.sku.localeCompare(y.sku);
    });
}

// ─────────────────────────────── BR-FC-003 Cobranza esperada ───────────────────────────────

export const CASHFLOW_WEEKS = 8;
export const CASHFLOW_NOTE = 'estimado: no hay registro de pagos';
export const PROBABILITY_TABLE = [
  { fromDays: 0, toDays: 30, probability: 0.9 },
  { fromDays: 31, toDays: 60, probability: 0.7 },
  { fromDays: 61, toDays: 90, probability: 0.5 },
  { fromDays: 91, toDays: null, probability: 0.25 },
] as const;
const OVERDUE_RANGES = ['1-30', '31-60', '61-90', '90+'] as const;

/** Probabilidad de cobro según la antigüedad `max(0, hoy − due_date)` en días. */
export function collectionProbability(ageDays: number): number {
  const age = Math.max(0, ageDays);
  for (const r of PROBABILITY_TABLE) if (r.toDays === null || age <= r.toDays) return r.probability;
  return 0.25;
}

export interface ReceivableInput {
  total: number;
  dueDate: string;
  /** Si se indica, solo cuentan las `issued` (pendientes de cobro). */
  status?: string;
}

interface Acc {
  count: number;
  amount: number;
  expected: number;
}
const acc = (): Acc => ({ count: 0, amount: 0, expected: 0 });
const add = (a: Acc, total: number, p: number) => {
  a.count++;
  a.amount += total;
  a.expected += total * p;
};
const out = (a: Acc) => ({ count: a.count, amount: round2(a.amount), expected: round2(a.expected) });

/** BR-FC-003. Agrupa las facturas `issued` en 8 semanas desde hoy, `beyond` y vencidas por tramo. */
export function forecastCashflow(invoices: readonly ReceivableInput[], asOf: string) {
  const weeks = Array.from({ length: CASHFLOW_WEEKS }, acc);
  const beyond = acc();
  const buckets = OVERDUE_RANGES.map(acc);
  const overdue = acc();
  for (const inv of invoices) {
    if (inv.status !== undefined && inv.status !== 'issued') continue;
    const daysToDue = diffDaysIso(asOf, inv.dueDate);
    if (daysToDue >= 0) {
      const p = collectionProbability(0);
      const w = Math.floor(daysToDue / 7);
      add(w < CASHFLOW_WEEKS ? weeks[w] : beyond, inv.total, p);
    } else {
      const age = -daysToDue;
      const p = collectionProbability(age);
      const i = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
      add(buckets[i], inv.total, p);
      add(overdue, inv.total, p);
    }
  }
  const all = [...weeks, beyond, overdue];
  return {
    asOf,
    estimated: true as const,
    note: CASHFLOW_NOTE,
    probabilityTable: PROBABILITY_TABLE.map((r) => ({ ...r })),
    weeks: weeks.map((w, i) => ({ weekStart: addDaysIso(asOf, i * 7), weekEnd: addDaysIso(asOf, i * 7 + 6), ...out(w) })),
    beyond: out(beyond),
    overdue: {
      ...out(overdue),
      buckets: buckets.map((b, i) => ({ range: OVERDUE_RANGES[i], count: b.count, amount: round2(b.amount), probability: PROBABILITY_TABLE[i].probability, expected: round2(b.expected) })),
    },
    totals: { amount: round2(all.reduce((s, a) => s + a.amount, 0)), expected: round2(all.reduce((s, a) => s + a.expected, 0)) },
  };
}
