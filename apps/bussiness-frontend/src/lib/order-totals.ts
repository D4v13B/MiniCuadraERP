import { calcLine, round2 } from '@cuadra/shared';

export interface DraftLine {
  quantity: number;
  unitPrice: number;
  taxRate: number;
}

export interface OrderTotals {
  lines: Array<{ subtotal: number; tax: number; total: number }>;
  subtotal: number;
  tax: number;
  total: number;
}

/**
 * Vista previa de totales del pedido. Usa `calcLine` de @cuadra/shared (el mismo
 * cálculo que la API: ITBMS por línea redondeado a 2 decimales). El total oficial
 * lo devuelve la API al crear el pedido.
 */
export function calcOrderTotals(lines: DraftLine[]): OrderTotals {
  const out = lines.map((l) => {
    const qty = Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 0;
    const price = Number.isFinite(l.unitPrice) && l.unitPrice > 0 ? l.unitPrice : 0;
    const { subtotal, tax } = calcLine(qty, price, l.taxRate || 0);
    return { subtotal, tax, total: round2(subtotal + tax) };
  });
  const subtotal = round2(out.reduce((s, l) => s + l.subtotal, 0));
  const tax = round2(out.reduce((s, l) => s + l.tax, 0));
  return { lines: out, subtotal, tax, total: round2(subtotal + tax) };
}
