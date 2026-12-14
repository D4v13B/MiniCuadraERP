import { describe, expect, it } from 'vitest';
import { calcLine } from '@cuadra/shared';
import { calcOrderTotals } from './order-totals';

describe('calcOrderTotals', () => {
  it('coincide línea por línea con calcLine de @cuadra/shared', () => {
    const lines = [
      { quantity: 2, unitPrice: 850, taxRate: 0.07 },
      { quantity: 3, unitPrice: 45, taxRate: 0.07 },
      { quantity: 1.5, unitPrice: 19.99, taxRate: 0.1 },
      { quantity: 7, unitPrice: 3.33, taxRate: 0.15 },
      { quantity: 4, unitPrice: 12.5, taxRate: 0 },
    ];
    const t = calcOrderTotals(lines);
    lines.forEach((l, i) => {
      const ref = calcLine(l.quantity, l.unitPrice, l.taxRate);
      expect(t.lines[i].subtotal).toBe(ref.subtotal);
      expect(t.lines[i].tax).toBe(ref.tax);
    });
  });

  it('calcula el ejemplo del pedido de laptops + instalación (ITBMS 7%)', () => {
    const t = calcOrderTotals([
      { quantity: 2, unitPrice: 850, taxRate: 0.07 },
      { quantity: 3, unitPrice: 45, taxRate: 0.07 },
    ]);
    expect(t.subtotal).toBe(1835);
    expect(t.tax).toBe(128.45);
    expect(t.total).toBe(1963.45);
  });

  it('redondea el ITBMS por línea a 2 decimales (no sobre el total)', () => {
    // Cada línea: 0.50 × 7% = 0.035 → 0.04. Por línea suma 0.08; sobre el total sería 0.07.
    const t = calcOrderTotals([
      { quantity: 1, unitPrice: 0.5, taxRate: 0.07 },
      { quantity: 1, unitPrice: 0.5, taxRate: 0.07 },
    ]);
    expect(t.lines.map((l) => l.tax)).toEqual([0.04, 0.04]);
    expect(t.tax).toBe(0.08);
    expect(t.total).toBe(1.08);
  });

  it('redondea medio centavo alejándose de cero (half away from zero)', () => {
    // 1.005 × 1 → subtotal 1.01 (evita el error binario de 1.005)
    expect(calcOrderTotals([{ quantity: 1, unitPrice: 1.005, taxRate: 0 }]).subtotal).toBe(1.01);
    // 10.05 × 7% = 0.7035 → 0.70
    expect(calcOrderTotals([{ quantity: 1, unitPrice: 10.05, taxRate: 0.07 }]).tax).toBe(0.7);
  });

  it('evita errores de coma flotante en la suma', () => {
    const t = calcOrderTotals([
      { quantity: 1, unitPrice: 0.1, taxRate: 0 },
      { quantity: 1, unitPrice: 0.2, taxRate: 0 },
    ]);
    expect(t.subtotal).toBe(0.3);
  });

  it('ignora cantidades o precios vacíos, negativos o no numéricos en la vista previa', () => {
    const t = calcOrderTotals([
      { quantity: Number.NaN, unitPrice: 10, taxRate: 0.07 },
      { quantity: -2, unitPrice: 10, taxRate: 0.07 },
      { quantity: 1, unitPrice: Number(''), taxRate: 0.07 },
    ]);
    expect(t).toEqual({ lines: [{ subtotal: 0, tax: 0, total: 0 }, { subtotal: 0, tax: 0, total: 0 }, { subtotal: 0, tax: 0, total: 0 }], subtotal: 0, tax: 0, total: 0 });
  });

  it('devuelve ceros para un pedido sin líneas', () => {
    expect(calcOrderTotals([])).toEqual({ lines: [], subtotal: 0, tax: 0, total: 0 });
  });
});
