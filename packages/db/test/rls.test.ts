import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { closeDb, getDb, withTenantTx, SEED } from '../src/index.js';

class Rollback extends Error {}
const ctxA = { tenantId: SEED.tenant, companyId: SEED.companyA };

afterAll(closeDb);

describe('Row Level Security (SPEC-04)', () => {
  it('AC-TEN-003 con contexto de la empresa A solo se ven productos de A', async () => {
    const rows = await withTenantTx(ctxA, (tx) => tx.execute(sql`SELECT DISTINCT company_id FROM products`));
    expect(rows.rows.map((r) => r.company_id)).toEqual([SEED.companyA]);
  });

  it('AC-TEN-003 sin contexto no se ve ninguna fila (falla cerrada)', async () => {
    const rows = await getDb().execute(sql`SELECT count(*)::int AS n FROM products`);
    expect(rows.rows[0].n).toBe(0);
  });

  it('AC-TEN-003 no se puede insertar en otra empresa', async () => {
    await expect(
      withTenantTx(ctxA, (tx) =>
        tx.execute(sql`INSERT INTO third_parties (tenant_id, company_id, name) VALUES (${SEED.tenant}, ${SEED.companyB}, 'Intruso')`),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('AC-TEN-003 un tenant no ve las empresas de otro tenant', async () => {
    const rows = await withTenantTx({ tenantId: SEED.tenant }, (tx) => tx.execute(sql`SELECT id FROM companies`));
    const ids = rows.rows.map((r) => r.id);
    expect(ids).toContain(SEED.companyA);
    expect(ids).not.toContain(SEED.companyOther);
  });

  it('AC-AUD-002 audit_log y stock_movements son append-only para cuadra_app', async () => {
    await expect(withTenantTx(ctxA, (tx) => tx.execute(sql`UPDATE stock_movements SET quantity = 0`))).rejects.toThrow(/permission denied/);
    await expect(withTenantTx(ctxA, (tx) => tx.execute(sql`DELETE FROM audit_log`))).rejects.toThrow(/permission denied/);
  });

  it('SEC: cuadra_app no lee refresh_tokens directamente', async () => {
    await expect(getDb().execute(sql`SELECT * FROM refresh_tokens`)).rejects.toThrow(/permission denied/);
  });

  it('BR-ACC-001/002 el trigger rechaza asientos descuadrados y modificar posteados', async () => {
    await expect(
      withTenantTx(ctxA, async (tx) => {
        const acc = await tx.execute(sql`SELECT id FROM accounts WHERE code = '1.1.01'`);
        const e = await tx.execute(
          sql`INSERT INTO journal_entries (tenant_id, company_id, date, description) VALUES (${SEED.tenant}, ${SEED.companyA}, current_date, 'x') RETURNING id`,
        );
        await tx.execute(
          sql`INSERT INTO journal_lines (tenant_id, company_id, entry_id, account_id, debit) VALUES (${SEED.tenant}, ${SEED.companyA}, ${e.rows[0].id}, ${acc.rows[0].id}, 10)`,
        );
        await tx.execute(sql`UPDATE journal_entries SET status = 'posted' WHERE id = ${e.rows[0].id}`);
      }),
    ).rejects.toThrow(/unbalanced_entry/);

    await expect(
      withTenantTx(ctxA, (tx) => tx.execute(sql`UPDATE journal_entries SET description = 'hack' WHERE status = 'posted'`)),
    ).rejects.toThrow(/invalid_state/);
  });

  it('BR-ACC-001 camino feliz: borrador → líneas → posteo cuadrado', async () => {
    const status = await withTenantTx(ctxA, async (tx) => {
      const acc = await tx.execute(sql`SELECT id, code FROM accounts WHERE code IN ('1.1.01','3.1.01') ORDER BY code`);
      const e = await tx.execute(sql`INSERT INTO journal_entries (tenant_id, company_id, date, description) VALUES (${SEED.tenant}, ${SEED.companyA}, current_date, 'ok') RETURNING id`);
      const id = e.rows[0].id;
      await tx.execute(sql`INSERT INTO journal_lines (tenant_id, company_id, entry_id, account_id, debit) VALUES (${SEED.tenant}, ${SEED.companyA}, ${id}, ${acc.rows[0].id}, 5)`);
      await tx.execute(sql`INSERT INTO journal_lines (tenant_id, company_id, entry_id, account_id, credit) VALUES (${SEED.tenant}, ${SEED.companyA}, ${id}, ${acc.rows[1].id}, 5)`);
      await tx.execute(sql`UPDATE journal_entries SET status = 'posted' WHERE id = ${id}`);
      const r = await tx.execute(sql`SELECT status FROM journal_entries WHERE id = ${id}`);
      throw new Rollback(r.rows[0].status as string); // revierte para no ensuciar el seed
    }).catch((e) => (e instanceof Rollback ? e.message : Promise.reject(e)));
    expect(status).toBe('posted');
  });

  it('BR-ACC-002 las líneas y asientos posteados no se pueden modificar ni borrar', async () => {
    await expect(withTenantTx(ctxA, (tx) => tx.execute(sql`UPDATE journal_lines SET debit = debit + 1 WHERE debit > 0`))).rejects.toThrow(/invalid_state/);
    await expect(withTenantTx(ctxA, (tx) => tx.execute(sql`DELETE FROM journal_lines`))).rejects.toThrow(/invalid_state/);
    await expect(withTenantTx(ctxA, (tx) => tx.execute(sql`DELETE FROM journal_entries WHERE status = 'posted'`))).rejects.toThrow(/invalid_state/);
  });

  it('SPEC-04 las conversaciones IA solo las ve su dueño', async () => {
    const users = await getDb().execute(sql`SELECT * FROM auth_find_user('admin@demo.pa')`);
    const other = await getDb().execute(sql`SELECT * FROM auth_find_user('contador@demo.pa')`);
    const owner = { ...ctxA, userId: users.rows[0].id as string };
    const n = await withTenantTx(owner, async (tx) => {
      // Todo se revierte al final para que la prueba sea idempotente
      await tx.execute(sql`INSERT INTO ai_conversations (tenant_id, company_id, user_id, title) VALUES (${SEED.tenant}, ${SEED.companyA}, ${owner.userId}, 'privada')`);
      const mine = await tx.execute(sql`SELECT count(*)::int n FROM ai_conversations WHERE title = 'privada'`);
      await tx.execute(sql`SELECT set_config('app.user_id', ${other.rows[0].id as string}, true)`);
      const theirs = await tx.execute(sql`SELECT count(*)::int n FROM ai_conversations WHERE title = 'privada'`);
      throw new Rollback(JSON.stringify([mine.rows[0].n, theirs.rows[0].n]));
    }).catch((e) => (e instanceof Rollback ? JSON.parse(e.message) : Promise.reject(e)));
    expect(n).toEqual([1, 0]);
  });

  it('auth_find_user funciona sin contexto (SECURITY DEFINER)', async () => {
    const r = await getDb().execute(sql`SELECT * FROM auth_find_user('admin@demo.pa')`);
    expect(r.rows[0].tenant_id).toBe(SEED.tenant);
  });
});
