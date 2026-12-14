/** Redondeo contable a 2 decimales (half away from zero) — BR-SALES-004. */
export function round2(n: number): number {
  const s = Math.sign(n) || 1;
  return (s * Math.round((Math.abs(n) + Number.EPSILON) * 100)) / 100;
}
export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export interface LineCalc { subtotal: number; tax: number }
export function calcLine(quantity: number, unitPrice: number, taxRate: number): LineCalc {
  const subtotal = round2(quantity * unitPrice);
  return { subtotal, tax: round2(subtotal * taxRate) };
}

/** BR-INV-003 — costo promedio ponderado. */
export function weightedAverageCost(qty: number, avg: number, inQty: number, inCost: number): number {
  const total = qty + inQty;
  if (total <= 0) return inCost;
  return round4((qty * avg + inQty * inCost) / total);
}
