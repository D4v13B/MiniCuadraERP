import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DateRangeQuery, JournalEntryInput, ListQuery, round2 } from '@cuadra/shared';
import { defineRoute, newRouter } from '../lib/route.js';
import { tx } from '../lib/context.js';
import type { Tx } from '@cuadra/db';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { createDraft, postDraft, postEntry } from '../services/posting.js';
import { today } from '../lib/num.js';

export const accountingRouter = newRouter();
const P = '/api/v1';
const M = 'accounting' as const;

defineRoute(accountingRouter, P, { method: 'get', path: '/accounting/accounts', permission: 'accounting:read', module: M, tag: 'Contabilidad', summary: 'Plan de cuentas NIIF con saldos' }, async ({ req }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT a.id, a.code, a.name, a.type, a.system_role, a.is_postable,
             coalesce(sum(l.debit) FILTER (WHERE e.status = 'posted'), 0)::float AS debit,
             coalesce(sum(l.credit) FILTER (WHERE e.status = 'posted'), 0)::float AS credit
      FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id LEFT JOIN journal_entries e ON e.id = l.entry_id
      GROUP BY a.id ORDER BY a.code`);
    return { data: r.rows.map((a) => ({ ...a, balance: round2(['asset', 'expense'].includes(String(a.type)) ? Number(a.debit) - Number(a.credit) : Number(a.credit) - Number(a.debit)) })) };
  }),
);

async function loadEntry(t: Tx, id: string) {
  const e = await t.execute(sql`SELECT id, number, date::text, description, source, source_id, status, reversal_of, posted_at, created_at FROM journal_entries WHERE id = ${id}`);
  if (!e.rowCount) throw notFound('Asiento');
  const lines = await t.execute(sql`
    SELECT a.code, a.name, l.debit::float, l.credit::float, l.description
    FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.entry_id = ${id} ORDER BY l.debit DESC, a.code`);
  return { ...e.rows[0], lines: lines.rows };
}

defineRoute(
  accountingRouter,
  P,
  { method: 'get', path: '/accounting/journal-entries', permission: 'accounting:read', module: M, tag: 'Contabilidad', summary: 'Libro diario', query: ListQuery.extend({ source: z.string().optional(), status: z.enum(['draft', 'posted']).optional() }) },
  async ({ req, query }) =>
    tx(req, async (t) => {
      const r = await t.execute(sql`
        SELECT e.id, e.number, e.date::text, e.description, e.source, e.status,
               coalesce(sum(l.debit), 0)::float AS total
        FROM journal_entries e LEFT JOIN journal_lines l ON l.entry_id = e.id
        WHERE (${query.source ?? null}::text IS NULL OR e.source = ${query.source ?? null}::text)
          AND (${query.status ?? null}::text IS NULL OR e.status = ${query.status ?? null}::text)
          AND (${query.q ?? null}::text IS NULL OR e.description ILIKE '%' || ${query.q ?? null}::text || '%')
        GROUP BY e.id ORDER BY e.date DESC, e.number DESC NULLS FIRST LIMIT ${query.limit} OFFSET ${query.offset}`);
      return { data: r.rows };
    }),
);

defineRoute(accountingRouter, P, { method: 'get', path: '/accounting/journal-entries/:id', permission: 'accounting:read', module: M, tag: 'Contabilidad', summary: 'Detalle de asiento' }, async ({ req, params }) =>
  tx(req, (t) => loadEntry(t, params.id)),
);

/** AC-ACC-001: el asiento manual nace en borrador y debe cuadrar. */
defineRoute(accountingRouter, P, { method: 'post', path: '/accounting/journal-entries', permission: 'accounting:journal:write', module: M, tag: 'Contabilidad', summary: 'Crear asiento manual (borrador)', body: JournalEntryInput }, async ({ req, body }) =>
  tx(req, async (t) => {
    const id = await createDraft(t, req.ctx, { date: body.date, description: body.description, source: 'manual', lines: body.lines });
    const entry = await loadEntry(t, id);
    await audit(t, req.ctx, 'create', 'journal_entry', id, null, entry);
    return entry;
  }),
);

/** BR-ACC-002/003 */
defineRoute(accountingRouter, P, { method: 'post', path: '/accounting/journal-entries/:id/post', permission: 'accounting:journal:post', module: M, tag: 'Contabilidad', summary: 'Postear asiento', status: 200 }, async ({ req, params }) =>
  tx(req, async (t) => {
    const number = await postDraft(t, params.id);
    await audit(t, req.ctx, 'post', 'journal_entry', params.id, { status: 'draft' }, { status: 'posted', number });
    return loadEntry(t, params.id);
  }),
);

/** AC-ACC-005: reversa de un asiento posteado. */
defineRoute(accountingRouter, P, { method: 'post', path: '/accounting/journal-entries/:id/reverse', permission: 'accounting:journal:post', module: M, tag: 'Contabilidad', summary: 'Reversar asiento posteado' }, async ({ req, params }) =>
  tx(req, async (t) => {
    const orig = (await loadEntry(t, params.id)) as Record<string, unknown> & { lines: Array<{ code: string; debit: number; credit: number }> };
    if (orig.status !== 'posted') throw conflict('invalid_state', 'Solo se reversan asientos posteados');
    // Los asientos automáticos se corrigen desde su documento de origen (factura o inventario), no aquí
    if (orig.source !== 'manual') throw conflict('invalid_state', `El asiento proviene de "${orig.source}"; corríjalo desde su documento de origen`);
    const done = await t.execute(sql`SELECT 1 FROM journal_entries WHERE reversal_of = ${params.id}`);
    if (done.rowCount) throw conflict('invalid_state', 'El asiento ya fue reversado');
    const rev = await postEntry(t, req.ctx, {
      date: today(),
      description: `Reversa del asiento #${orig.number}: ${orig.description}`,
      source: 'reversal',
      sourceId: params.id,
      reversalOf: params.id,
      lines: orig.lines.map((l) => ({ accountCode: l.code, debit: l.credit, credit: l.debit })),
    });
    await audit(t, req.ctx, 'reverse', 'journal_entry', params.id, null, rev);
    return loadEntry(t, rev.id);
  }),
);

defineRoute(accountingRouter, P, { method: 'get', path: '/accounting/periods', permission: 'accounting:read', module: M, tag: 'Contabilidad', summary: 'Periodos contables' }, async ({ req }) =>
  tx(req, async (t) => ({ data: (await t.execute(sql`SELECT id, year, month, status, closed_at FROM fiscal_periods ORDER BY year DESC, month DESC`)).rows })),
);

defineRoute(accountingRouter, P, { method: 'post', path: '/accounting/periods/:id/close', permission: 'accounting:period:close', module: M, tag: 'Contabilidad', summary: 'Cerrar periodo', status: 200 }, async ({ req, params }) =>
  tx(req, async (t) => {
    const drafts = await t.execute(sql`
      SELECT count(*)::int AS n FROM journal_entries e JOIN fiscal_periods p ON p.id = ${params.id}
      WHERE e.status = 'draft' AND extract(year FROM e.date) = p.year AND extract(month FROM e.date) = p.month`);
    const pending = Number(drafts.rows[0].n);
    if (pending > 0) throw conflict('invalid_state', `Hay ${pending} asiento(s) en borrador en el periodo`);
    const r = await t.execute(sql`UPDATE fiscal_periods SET status = 'closed', closed_at = now() WHERE id = ${params.id} AND status = 'open' RETURNING id, year, month, status`);
    if (!r.rowCount) throw conflict('invalid_state', 'El periodo no existe o ya está cerrado');
    await audit(t, req.ctx, 'close', 'fiscal_period', params.id, { status: 'open' }, r.rows[0]);
    return r.rows[0];
  }),
);

// ===== Reportes financieros (BR-ACC-006: solo asientos posteados) =====
const range = (q: z.infer<typeof DateRangeQuery>) => ({ from: q.from ?? '1900-01-01', to: q.to ?? '2999-12-31' });

defineRoute(accountingRouter, P, { method: 'get', path: '/reports/trial-balance', permission: 'reports:read', module: M, tag: 'Reportes', summary: 'Balance de prueba', query: DateRangeQuery }, async ({ req, query }) =>
  tx(req, async (t) => {
    const { from, to } = range(query);
    const r = await t.execute(sql`
      SELECT a.code, a.name, a.type, sum(l.debit)::float AS debit, sum(l.credit)::float AS credit
      FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND e.date BETWEEN ${from}::date AND ${to}::date
      GROUP BY a.id ORDER BY a.code`);
    const debit = round2(r.rows.reduce((s, x) => s + Number(x.debit), 0));
    const credit = round2(r.rows.reduce((s, x) => s + Number(x.credit), 0));
    return { from, to, data: r.rows, totals: { debit, credit, balanced: debit === credit } };
  }),
);

async function sumsByType(t: Tx, from: string, to: string) {
  const r = await t.execute(sql`
    SELECT a.code, a.name, a.type, (sum(l.debit) - sum(l.credit))::float AS net
    FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
    WHERE e.status = 'posted' AND e.date BETWEEN ${from}::date AND ${to}::date
    GROUP BY a.id ORDER BY a.code`);
  return r.rows as Array<{ code: string; name: string; type: string; net: number }>;
}

defineRoute(accountingRouter, P, { method: 'get', path: '/reports/income-statement', permission: 'reports:read', module: M, tag: 'Reportes', summary: 'Estado de resultados', query: DateRangeQuery }, async ({ req, query }) =>
  tx(req, async (t) => {
    const { from, to } = range(query);
    const rows = await sumsByType(t, from, to);
    const income = rows.filter((r) => r.type === 'income').map((r) => ({ ...r, amount: round2(-r.net) }));
    const expenses = rows.filter((r) => r.type === 'expense').map((r) => ({ ...r, amount: round2(r.net) }));
    const totalIncome = round2(income.reduce((s, r) => s + r.amount, 0));
    const totalExpenses = round2(expenses.reduce((s, r) => s + r.amount, 0));
    return { from, to, income, expenses, totalIncome, totalExpenses, netIncome: round2(totalIncome - totalExpenses) };
  }),
);

defineRoute(
  accountingRouter,
  P,
  { method: 'get', path: '/reports/balance-sheet', permission: 'reports:read', module: M, tag: 'Reportes', summary: 'Estado de situación financiera', query: z.object({ asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) },
  async ({ req, query }) =>
    tx(req, async (t) => {
      const asOf = query.asOf ?? today();
      const rows = await sumsByType(t, '1900-01-01', asOf);
      const pick = (type: string, sign: number) => rows.filter((r) => r.type === type).map((r) => ({ code: r.code, name: r.name, amount: round2(sign * r.net) }));
      const assets = pick('asset', 1);
      const liabilities = pick('liability', -1);
      const equity = pick('equity', -1);
      const earnings = round2(rows.filter((r) => r.type === 'income' || r.type === 'expense').reduce((s, r) => s - r.net, 0));
      equity.push({ code: '3.9', name: 'Resultado del ejercicio', amount: earnings });
      const total = (xs: { amount: number }[]) => round2(xs.reduce((s, x) => s + x.amount, 0));
      return { asOf, assets, liabilities, equity, totals: { assets: total(assets), liabilities: total(liabilities), equity: total(equity), balanced: total(assets) === round2(total(liabilities) + total(equity)) } };
    }),
);

defineRoute(accountingRouter, P, { method: 'get', path: '/reports/receivables-aging', permission: 'reports:read', module: M, tag: 'Reportes', summary: 'Cartera por edades' }, async ({ req }) =>
  tx(req, async (t) => {
    const r = await t.execute(sql`
      SELECT c.id AS customer_id, c.name AS customer,
        -- BR-SALES-005: tramos por días de vencida (current_date - due_date)
        sum(i.total) FILTER (WHERE i.due_date >= current_date)::float AS "current",
        sum(i.total) FILTER (WHERE current_date - i.due_date BETWEEN 1 AND 30)::float AS "d1_30",
        sum(i.total) FILTER (WHERE current_date - i.due_date BETWEEN 31 AND 60)::float AS "d31_60",
        sum(i.total) FILTER (WHERE current_date - i.due_date BETWEEN 61 AND 90)::float AS "d61_90",
        sum(i.total) FILTER (WHERE current_date - i.due_date > 90)::float AS "d90_plus",
        sum(i.total) FILTER (WHERE i.due_date < current_date)::float AS overdue,
        sum(i.total)::float AS total
      FROM invoices i JOIN third_parties c ON c.id = i.customer_id
      WHERE i.status = 'issued' GROUP BY c.id ORDER BY total DESC`);
    const data = r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v ?? 0])));
    const total = round2(data.reduce((s, x) => s + Number(x.total), 0));
    return { data, total };
  }),
);
