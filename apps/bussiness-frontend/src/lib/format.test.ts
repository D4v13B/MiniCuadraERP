import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatMoney, parseTs, toNumber } from './format';

const reference = new Intl.NumberFormat('es-PA', { style: 'currency', currency: 'USD' });

describe('formatMoney', () => {
  it('usa Intl es-PA con USD', () => {
    expect(formatMoney(1234.5)).toBe(reference.format(1234.5));
    expect(formatMoney(1234.5)).toMatch(/1,234\.50/);
  });

  it('siempre muestra 2 decimales', () => {
    expect(formatMoney(10)).toMatch(/10\.00$/);
    expect(formatMoney(0.1 + 0.2)).toMatch(/0\.30$/);
  });

  it('acepta strings numéricas de Postgres (numeric)', () => {
    expect(formatMoney('1963.4500')).toBe(reference.format(1963.45));
  });

  it('trata null, undefined, vacío y no numéricos como 0', () => {
    for (const v of [null, undefined, '', 'abc', Number.NaN, Infinity]) expect(formatMoney(v)).toBe(reference.format(0));
  });

  it('formatea negativos y evita "-0.00"', () => {
    expect(formatMoney(-10)).toBe(reference.format(-10));
    expect(formatMoney(-0)).toBe(reference.format(0));
    expect(formatMoney(-0.001)).toBe(reference.format(0));
  });

  it('formatea millones con separador de miles', () => {
    expect(formatMoney(1_000_000)).toMatch(/1,000,000\.00/);
  });
});

describe('toNumber', () => {
  it('convierte strings y descarta valores no finitos', () => {
    expect(toNumber('12.5')).toBe(12.5);
    expect(toNumber(null)).toBe(0);
    expect(toNumber('x')).toBe(0);
  });
});

describe('formatDate', () => {
  it('no desplaza fechas puras por zona horaria', () => {
    const out = formatDate('2026-01-01');
    expect(out).toContain('2026');
    expect(out).toMatch(/01/);
    expect(out).not.toContain('2025');
  });
  it('devuelve un guion para valores vacíos', () => {
    expect(formatDate(null)).toBe('—');
  });
});

describe('parseTs / formatDateTime con timestamps de Postgres', () => {
  const pg = '2026-12-14 14:20:19.68664+00';
  it('parsea offset "+00" y microsegundos', () => {
    expect(parseTs(pg).toISOString()).toBe('2026-12-14T14:20:19.686Z');
    expect(parseTs('2026-12-14 09:20:19-05').toISOString()).toBe('2026-12-14T14:20:19.000Z');
  });
  it('no confunde el día de una fecha pura con un offset', () => {
    expect(Number.isNaN(parseTs('2026-12-14').getTime())).toBe(false);
    expect(formatDateTime('2026-12-14')).toMatch(/2026/);
  });
  it('formatDateTime ya no devuelve el texto crudo', () => {
    expect(formatDateTime(pg)).not.toBe(pg);
    expect(formatDateTime(pg)).toMatch(/2026/);
  });
  it('formatDate acepta el mismo formato', () => {
    expect(formatDate(pg)).not.toBe(pg);
  });
});
