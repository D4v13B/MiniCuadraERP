/**
 * SPEC-08 — Pruebas unitarias PURAS de services/forecast.ts (sin BD, sin app).
 */
import { describe, expect, it } from 'vitest';
import { ForecastQuery } from '@cuadra/shared';
import {
  MIN_SALES_DAYS,
  Z80,
  addDaysIso,
  collectionProbability,
  forecastCashflow,
  forecastSales,
  forecastStockout,
  linearRegression,
  stockoutItem,
} from '../src/services/forecast.js';

const AS_OF = '2026-12-14';

/** Generador pseudoaleatorio con semilla fija (mulberry32). */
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

/** Serie diaria de `days` días que termina en AS_OF: tendencia creciente + patrón semanal + ruido. */
function syntheticSeries(days: number, seed = 42) {
  const r = rng(seed);
  const weekly = [0.5, 1.1, 1.0, 1.0, 1.15, 1.3, 0.95]; // domingo..sábado
  return Array.from({ length: days }, (_, i) => {
    const date = addDaysIso(AS_OF, i - (days - 1));
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    const value = (1000 + 12 * i) * weekly[wd] * (0.9 + 0.2 * r());
    return { date, value };
  });
}

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;

describe('BR-FC-001 Proyección de ventas', () => {
  it('regresión lineal por mínimos cuadrados', () => {
    const { a, b } = linearRegression([1, 3, 5, 7]);
    expect(a).toBeCloseTo(1, 10);
    expect(b).toBeCloseTo(2, 10);
  });

  it('AC-FC-001 serie de 90 días con tendencia y patrón semanal → la proyección de 30 días crece', () => {
    const history = syntheticSeries(90);
    const f = forecastSales(history, 30, AS_OF);
    expect(f.insufficientData).toBe(false);
    expect(f.forecast).toHaveLength(30);
    expect(f.forecast[0].date).toBe('2026-12-15');
    expect(f.forecast[29].date).toBe('2027-01-13');
    expect(f.model.slope).toBeGreaterThan(0);
    const last30 = mean(history.slice(-30).map((p) => p.value));
    expect(mean(f.forecast.map((p) => p.value))).toBeGreaterThan(last30);
  });

  it('AC-FC-001 banda del 80 %: low <= value <= high, high − value = 1,28·σ y low >= 0', () => {
    const f = forecastSales(syntheticSeries(90), 30, AS_OF);
    const band = Z80 * f.model.sigma;
    expect(f.model.sigma).toBeGreaterThan(0);
    for (const p of f.forecast) {
      expect(p.low).toBeLessThanOrEqual(p.value);
      expect(p.value).toBeLessThanOrEqual(p.high);
      expect(p.low).toBeGreaterThanOrEqual(0);
      expect(Math.abs(p.high - p.value - band)).toBeLessThanOrEqual(0.011); // redondeo a 2 decimales
    }
    expect(f.totals.value).toBeCloseTo(f.forecast.reduce((s, p) => s + p.value, 0), 0);
  });

  it('AC-FC-001 factores de día de la semana normalizados (promedio 1) y reflejados en la proyección', () => {
    const f = forecastSales(syntheticSeries(120), 30, AS_OF);
    expect(mean(f.model.weekdayFactors)).toBeCloseTo(1, 10);
    // El patrón sintético tiene el domingo (0,5) muy por debajo del sábado (1,3)
    expect(f.model.weekdayFactors[0]).toBeLessThan(f.model.weekdayFactors[6]);
  });

  it('AC-FC-001 con tendencia decreciente la proyección nunca es negativa', () => {
    const history = Array.from({ length: 60 }, (_, i) => ({ date: addDaysIso(AS_OF, i - 59), value: Math.max(1, 600 - 10 * i) }));
    const f = forecastSales(history, 90, AS_OF);
    expect(f.forecast).toHaveLength(90);
    for (const p of f.forecast) {
      expect(p.value).toBeGreaterThanOrEqual(0);
      expect(p.low).toBeGreaterThanOrEqual(0);
    }
  });

  it('AC-FC-001 sin ventas suficientes → insufficientData y sin proyección', () => {
    const zeros = Array.from({ length: 180 }, (_, i) => ({ date: addDaysIso(AS_OF, i - 179), value: 0 }));
    const f = forecastSales(zeros, 30, AS_OF);
    expect(f.insufficientData).toBe(true);
    expect(f.forecast).toEqual([]);
    expect(f.totals).toEqual({ value: 0, low: 0, high: 0 });
    // Justo por debajo del mínimo de días con ventas
    const few = zeros.map((p, i) => (i >= 180 - (MIN_SALES_DAYS - 1) ? { ...p, value: 100 } : p));
    expect(forecastSales(few, 30, AS_OF).insufficientData).toBe(true);
    const enough = zeros.map((p, i) => (i >= 180 - MIN_SALES_DAYS ? { ...p, value: 100 } : p));
    expect(forecastSales(enough, 30, AS_OF).insufficientData).toBe(false);
  });

  it('AC-FC-001 ForecastQuery acepta 30/60/90 (30 por defecto) y rechaza 45', () => {
    expect(ForecastQuery.parse({}).horizon).toBe(30);
    expect(ForecastQuery.parse({ horizon: '60' }).horizon).toBe(60);
    expect(ForecastQuery.parse({ horizon: 90 }).horizon).toBe(90);
    expect(ForecastQuery.safeParse({ horizon: '45' }).success).toBe(false);
    expect(ForecastQuery.safeParse({ productId: 'no-es-uuid' }).success).toBe(false);
  });
});

describe('BR-FC-002 Quiebre de stock', () => {
  const base = { productId: 'p', sku: 'LAP-001', name: 'Laptop 14"' };

  it('AC-FC-002 stock 6 y 35 u en 28 días → cobertura 4.8, crítico y reponer 21', () => {
    const it0 = stockoutItem({ ...base, stock: 6, outflow: 35 }, AS_OF);
    expect(it0).toMatchObject({ avgDailyConsumption: 1.25, coverageDays: 4.8, stockoutDate: '2026-12-18', reorderQty: 21, status: 'critical' });
  });

  it('AC-FC-002 stock 0 → crítico', () => {
    expect(stockoutItem({ ...base, stock: 0, outflow: 28 }, AS_OF)).toMatchObject({ status: 'critical', coverageDays: 0, stockoutDate: AS_OF, reorderQty: 21 });
    expect(stockoutItem({ ...base, stock: 0, outflow: 0 }, AS_OF)).toMatchObject({ status: 'critical', coverageDays: null, reorderQty: 0 });
  });

  it('AC-FC-002 cobertura entre 7 y 21 días → warning; 21 o más → ok', () => {
    // consumo 1/día
    expect(stockoutItem({ ...base, stock: 7, outflow: 28 }, AS_OF).status).toBe('warning');
    expect(stockoutItem({ ...base, stock: 20, outflow: 28 }, AS_OF)).toMatchObject({ status: 'warning', reorderQty: 1 });
    expect(stockoutItem({ ...base, stock: 21, outflow: 28 }, AS_OF)).toMatchObject({ status: 'ok', reorderQty: 0 });
  });

  it('AC-FC-002 sin salidas y stock > 0 → ok, sin cobertura ni fecha de quiebre', () => {
    expect(stockoutItem({ ...base, stock: 15, outflow: 0 }, AS_OF)).toMatchObject({ status: 'ok', coverageDays: null, stockoutDate: null, reorderQty: 0, avgDailyConsumption: 0 });
  });

  it('ordena por cobertura ascendente con null al final', () => {
    const items = forecastStockout(
      [
        { productId: 'a', sku: 'A', name: 'A', stock: 10, outflow: 0 },
        { productId: 'b', sku: 'B', name: 'B', stock: 30, outflow: 28 },
        { productId: 'c', sku: 'C', name: 'C', stock: 3, outflow: 28 },
        { productId: 'd', sku: 'D', name: 'D', stock: 0, outflow: 0 },
      ],
      AS_OF,
    );
    expect(items.map((x) => x.sku)).toEqual(['C', 'B', 'D', 'A']);
  });
});

describe('BR-FC-003 Cobranza esperada', () => {
  const inv = (days: number, total: number, status = 'issued') => ({ total, dueDate: addDaysIso(AS_OF, days), status });

  it('AC-FC-003 probabilidades por antigüedad', () => {
    expect(collectionProbability(0)).toBe(0.9);
    expect(collectionProbability(30)).toBe(0.9);
    expect(collectionProbability(31)).toBe(0.7);
    expect(collectionProbability(60)).toBe(0.7);
    expect(collectionProbability(61)).toBe(0.5);
    expect(collectionProbability(90)).toBe(0.5);
    expect(collectionProbability(91)).toBe(0.25);
    expect(collectionProbability(-5)).toBe(0.9);
  });

  it('AC-FC-003 por vencer en 8 semanas, beyond, vencidas aparte y la pagada no aparece', () => {
    const r = forecastCashflow([inv(3, 100), inv(20, 200), inv(70, 500), inv(-10, 1000), inv(-45, 400), inv(-120, 800), inv(5, 999, 'paid')], AS_OF);
    expect(r.estimated).toBe(true);
    expect(r.note).toBe('estimado: no hay registro de pagos');
    expect(r.probabilityTable).toHaveLength(4);
    expect(r.weeks).toHaveLength(8);
    expect(r.weeks[0]).toEqual({ weekStart: '2026-12-14', weekEnd: '2026-12-20', count: 1, amount: 100, expected: 90 });
    expect(r.weeks[2]).toMatchObject({ weekStart: '2026-12-28', count: 1, amount: 200, expected: 180 });
    expect(r.weeks.reduce((s, w) => s + w.count, 0)).toBe(2);
    expect(r.beyond).toEqual({ count: 1, amount: 500, expected: 450 });
    expect(r.overdue).toMatchObject({ count: 3, amount: 2200, expected: 900 + 280 + 200 });
    expect(r.overdue.buckets).toEqual([
      { range: '1-30', count: 1, amount: 1000, probability: 0.9, expected: 900 },
      { range: '31-60', count: 1, amount: 400, probability: 0.7, expected: 280 },
      { range: '61-90', count: 0, amount: 0, probability: 0.5, expected: 0 },
      { range: '90+', count: 1, amount: 800, probability: 0.25, expected: 200 },
    ]);
    expect(r.totals).toEqual({ amount: 3000, expected: 90 + 180 + 450 + 1380 });
  });

  it('AC-FC-003 sin facturas → 8 semanas en cero', () => {
    const r = forecastCashflow([], AS_OF);
    expect(r.weeks).toHaveLength(8);
    expect(r.weeks[7]).toMatchObject({ weekStart: '2027-02-01', weekEnd: '2027-02-07', count: 0, amount: 0, expected: 0 });
    expect(r.totals).toEqual({ amount: 0, expected: 0 });
  });
});
