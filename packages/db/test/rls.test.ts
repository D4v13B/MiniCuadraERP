import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { closeDb, getDb, withTenantTx, SEED } from '../src/index.js';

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

  it('auth_find_user funciona sin contexto (SECURITY DEFINER)', async () => {
    const r = await getDb().execute(sql`SELECT * FROM auth_find_user('admin@demo.pa')`);
    expect(r.rows[0].tenant_id).toBe(SEED.tenant);
  });
});
