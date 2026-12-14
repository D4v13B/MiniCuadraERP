const moneyFmt = new Intl.NumberFormat('es-PA', { style: 'currency', currency: 'USD' });
const numberFmt = new Intl.NumberFormat('es-PA', { maximumFractionDigits: 4 });
const percentFmt = new Intl.NumberFormat('es-PA', { style: 'percent', maximumFractionDigits: 1 });
const dateFmt = new Intl.DateTimeFormat('es-PA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const dateTimeFmt = new Intl.DateTimeFormat('es-PA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Convierte valores de la API (number, string numérica de Postgres, null) a number finito. */
export function toNumber(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Monto en USD con formato es-PA. Acepta strings numéricas (numeric de Postgres). */
export function formatMoney(v: unknown): string {
  const n = toNumber(v);
  // Evita "-USD 0.00" por -0 o residuos de coma flotante.
  return moneyFmt.format(Math.abs(n) < 0.005 ? 0 : n);
}

export function formatNumber(v: unknown): string {
  return numberFmt.format(toNumber(v));
}

export function formatPercent(v: unknown): string {
  return percentFmt.format(toNumber(v));
}

/**
 * Parsea timestamps tal como los devuelve Postgres ("2026-12-14 14:20:19.68664+00"):
 * espacio → "T", offset "+HH" → "+HH:00" y fracción a 3 dígitos (ISO que acepta Date).
 */
export function parseTs(v: string): Date {
  const iso = v
    .trim()
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})$/, '$1$2:00');
  return new Date(iso);
}

/** Fecha "YYYY-MM-DD" o ISO → dd/mm/aaaa. Las fechas puras no se desplazan por zona horaria. */
export function formatDate(v: string | null | undefined): string {
  if (!v) return '—';
  const pure = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = pure ? new Date(`${v}T00:00:00Z`) : parseTs(v);
  if (Number.isNaN(d.getTime())) return v;
  return pure ? dateFmt.format(d) : dateFmt.format(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return '—';
  const d = parseTs(v);
  return Number.isNaN(d.getTime()) ? v : dateTimeFmt.format(d);
}

export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
