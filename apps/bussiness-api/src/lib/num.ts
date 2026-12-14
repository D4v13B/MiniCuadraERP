/** numeric de Postgres llega como string: convertir en el borde. */
export const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const today = () => new Date().toISOString().slice(0, 10);
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
