import { sql } from 'drizzle-orm';
import type { Tx } from '@cuadra/db';
import { round2 } from '@cuadra/shared';
import { AppError, conflict, badRequest } from '../lib/errors.js';
import type { RequestContext } from '../lib/context.js';

export type SystemRole = 'CASH' | 'AR' | 'INVENTORY' | 'AP' | 'TAX_PAYABLE' | 'EQUITY' | 'REVENUE' | 'COGS' | 'INV_ADJUST';

export interface PostingLine {
  role?: SystemRole;
  accountCode?: string;
  debit?: number;
  credit?: number;
  description?: string;
}

export interface EntryInput {
  date: string;
  description: string;
  source: 'manual' | 'invoice' | 'inventory' | 'reversal';
  sourceId?: string | null;
  reversalOf?: string | null;
  lines: PostingLine[];
}

/** BR-ACC-001: valida cuadre antes de tocar la BD (la BD lo vuelve a validar). */
export function assertBalanced(lines: PostingLine[]) {
  let d = 0;
  let c = 0;
  for (const l of lines) {
    const dr = round2(l.debit ?? 0);
    const cr = round2(l.credit ?? 0);
    if (dr < 0 || cr < 0 || (dr > 0 && cr > 0) || dr + cr === 0) throw new AppError(422, 'unbalanced_entry', 'Cada línea debe tener débito o crédito (no ambos) y ser mayor que 0');
    d += dr;
    c += cr;
  }
  if (round2(d) !== round2(c) || d === 0) throw new AppError(422, 'unbalanced_entry', `El asiento no cuadra: débitos ${round2(d).toFixed(2)} ≠ créditos ${round2(c).toFixed(2)}`);
}

/** BR-ACC-003 */
export async function assertPeriodOpen(t: Tx, date: string) {
  const [y, m] = date.split('-').map(Number);
  const r = await t.execute(sql`SELECT status FROM fiscal_periods WHERE year = ${y} AND month = ${m}`);
  const st = r.rows[0]?.status;
  if (!st) throw conflict('period_closed', `No existe periodo contable abierto para ${y}-${String(m).padStart(2, '0')}`);
  if (st === 'closed') throw conflict('period_closed', `El periodo ${y}-${String(m).padStart(2, '0')} está cerrado`);
}

async function resolveAccount(t: Tx, l: PostingLine): Promise<string> {
  const r = l.role
    ? await t.execute(sql`SELECT id, is_postable FROM accounts WHERE system_role = ${l.role}`)
    : await t.execute(sql`SELECT id, is_postable FROM accounts WHERE code = ${l.accountCode ?? ''}`);
  const a = r.rows[0] as { id: string; is_postable: boolean } | undefined;
  if (!a) throw badRequest(`Cuenta no encontrada: ${l.role ?? l.accountCode}`);
  if (!a.is_postable) throw badRequest(`La cuenta ${l.accountCode ?? l.role} es de agrupación y no admite movimientos`);
  return a.id;
}

async function nextEntryNumber(t: Tx): Promise<number> {
  // Serializa la numeración por empresa
  await t.execute(sql`SELECT id FROM companies WHERE id = app_company_id() FOR UPDATE`);
  const r = await t.execute(sql`SELECT coalesce(max(number), 0) + 1 AS n FROM journal_entries`);
  return Number(r.rows[0].n);
}

/** Crea un asiento en borrador (valida cuadre y cuentas). */
export async function createDraft(t: Tx, ctx: RequestContext, input: EntryInput) {
  const lines = input.lines.filter((l) => round2(l.debit ?? 0) + round2(l.credit ?? 0) > 0);
  assertBalanced(lines);
  const e = await t.execute(sql`
    INSERT INTO journal_entries (tenant_id, company_id, date, description, source, source_id, reversal_of, created_by)
    VALUES (${ctx.tenantId}, ${ctx.companyId}, ${input.date}, ${input.description}, ${input.source}, ${input.sourceId ?? null}, ${input.reversalOf ?? null}, ${ctx.userId})
    RETURNING id`);
  const entryId = e.rows[0].id as string;
  for (const l of lines) {
    await t.execute(sql`
      INSERT INTO journal_lines (tenant_id, company_id, entry_id, account_id, debit, credit, description)
      VALUES (${ctx.tenantId}, ${ctx.companyId}, ${entryId}, ${await resolveAccount(t, l)}, ${round2(l.debit ?? 0)}, ${round2(l.credit ?? 0)}, ${l.description ?? null})`);
  }
  return entryId;
}

/** Postea un borrador: periodo abierto + número consecutivo. El trigger revalida el cuadre. */
export async function postDraft(t: Tx, entryId: string) {
  const r = await t.execute(sql`SELECT status, date::text AS date FROM journal_entries WHERE id = ${entryId} FOR UPDATE`);
  const e = r.rows[0] as { status: string; date: string } | undefined;
  if (!e) throw new AppError(404, 'not_found', 'Asiento no encontrado');
  if (e.status !== 'draft') throw conflict('invalid_state', 'El asiento ya está posteado');
  await assertPeriodOpen(t, e.date);
  const number = await nextEntryNumber(t);
  await t.execute(sql`UPDATE journal_entries SET status = 'posted', posted_at = now(), number = ${number} WHERE id = ${entryId}`);
  return number;
}

/** Asiento automático: borrador + posteo en la misma transacción. */
export async function postEntry(t: Tx, ctx: RequestContext, input: EntryInput) {
  await assertPeriodOpen(t, input.date);
  const id = await createDraft(t, ctx, input);
  const number = await postDraft(t, id);
  return { id, number };
}
