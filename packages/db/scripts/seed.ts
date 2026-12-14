import pg from 'pg';
import { hash } from '@node-rs/argon2';
import { DATABASE_URL_OWNER } from '../src/env.js';
import { SEED, SEED_USERS, CHART_OF_ACCOUNTS, SEED_PRODUCTS, SEED_CUSTOMERS } from '../src/seed-data.js';

export async function seed() {
  const c = new pg.Client({ connectionString: DATABASE_URL_OWNER });
  await c.connect();
  const q = (text: string, values: unknown[] = []) => c.query(text, values);
  try {
    const exists = await q('SELECT 1 FROM tenants WHERE id = $1', [SEED.tenant]);
    if (exists.rowCount) {
      console.log('Seed ya aplicado (usa pnpm db:reset para reiniciar).');
      return;
    }
    await q('BEGIN');
    await q(`INSERT INTO tenants (id, name, plan_modules) VALUES ($1, 'Grupo Cuadra Demo', ARRAY['sales','inventory','accounting','projects'])`, [SEED.tenant]);
    await q(`INSERT INTO tenants (id, name) VALUES ($1, 'Otro Tenant S.A.')`, [SEED.otherTenant]);

    const companies = [
      { id: SEED.companyA, tenant: SEED.tenant, name: 'Cuadra Panamá S.A.', tax: '155-700-001', prefix: 'FA-A', branch: SEED.branchA, wh: SEED.warehouseA, branchName: 'Casa matriz — Obarrio' },
      { id: SEED.companyB, tenant: SEED.tenant, name: 'Cuadra Servicios S.A.', tax: '155-700-002', prefix: 'FA-B', branch: SEED.branchB, wh: SEED.warehouseB, branchName: 'Sucursal David' },
    ];
    await q(`INSERT INTO companies (id, tenant_id, name, tax_id, invoice_prefix) VALUES ($1, $2, 'Empresa Ajena S.A.', '000', 'X')`, [SEED.companyOther, SEED.otherTenant]);

    const year = new Date().getFullYear();
    for (const co of companies) {
      await q('INSERT INTO companies (id, tenant_id, name, tax_id, invoice_prefix) VALUES ($1,$2,$3,$4,$5)', [co.id, co.tenant, co.name, co.tax, co.prefix]);
      await q('INSERT INTO branches (id, tenant_id, company_id, name) VALUES ($1,$2,$3,$4)', [co.branch, co.tenant, co.id, co.branchName]);
      await q(`INSERT INTO warehouses (id, tenant_id, company_id, branch_id, name) VALUES ($1,$2,$3,$4,'Bodega principal')`, [co.wh, co.tenant, co.id, co.branch]);
      for (const a of CHART_OF_ACCOUNTS) {
        await q('INSERT INTO accounts (tenant_id, company_id, code, name, type, system_role, is_postable) VALUES ($1,$2,$3,$4,$5,$6,$7)', [
          co.tenant, co.id, a.code, a.name, a.type, a.role ?? null, a.postable ?? true,
        ]);
      }
      for (let m = 1; m <= 12; m++) {
        await q('INSERT INTO fiscal_periods (tenant_id, company_id, year, month) VALUES ($1,$2,$3,$4)', [co.tenant, co.id, year, m]);
      }
      for (const cu of SEED_CUSTOMERS) {
        await q(`INSERT INTO third_parties (tenant_id, company_id, kind, name, tax_id, email, payment_terms_days) VALUES ($1,$2,'customer',$3,$4,$5,$6)`, [
          co.tenant, co.id, co.id === SEED.companyB ? cu.name.replace('S.A.', '(B) S.A.') : cu.name, cu.taxId, cu.email, cu.terms,
        ]);
      }
      await q(`INSERT INTO third_parties (tenant_id, company_id, kind, name, tax_id, email) VALUES ($1,$2,'supplier','TecnoImport Panamá','155-444-999','ventas@tecnoimport.pa')`, [co.tenant, co.id]);

      // Productos y stock inicial con asiento de apertura (Dr Inventario / Cr Capital)
      let opening = 0;
      for (const p of SEED_PRODUCTS) {
        const r = await q(
          'INSERT INTO products (tenant_id, company_id, sku, name, unit_price, tax_rate, avg_cost, is_stockable) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
          [co.tenant, co.id, p.sku, p.name, p.price, 0.07, p.cost, !p.service],
        );
        if (p.qty > 0) {
          const pid = r.rows[0].id;
          await q('INSERT INTO stock_levels (tenant_id, company_id, warehouse_id, product_id, quantity) VALUES ($1,$2,$3,$4,$5)', [co.tenant, co.id, co.wh, pid, p.qty]);
          await q(`INSERT INTO stock_movements (tenant_id, company_id, warehouse_id, product_id, type, quantity, unit_cost, reference) VALUES ($1,$2,$3,$4,'in',$5,$6,'Inventario inicial')`, [
            co.tenant, co.id, co.wh, pid, p.qty, p.cost,
          ]);
          opening += p.qty * p.cost;
        }
      }
      const capital = 25000;
      const je = await q(
        `INSERT INTO journal_entries (tenant_id, company_id, number, date, description, source, status) VALUES ($1,$2,1,$3,'Asiento de apertura','manual','draft') RETURNING id`,
        [co.tenant, co.id, `${year}-01-01`],
      );
      const acc = async (code: string) => (await q('SELECT id FROM accounts WHERE company_id=$1 AND code=$2', [co.id, code])).rows[0].id;
      const lines: Array<[string, number, number]> = [
        ['1.1.05', opening, 0],
        ['1.1.01', capital, 0],
        ['3.1.01', 0, opening + capital],
      ];
      for (const [code, d, cr] of lines) {
        await q('INSERT INTO journal_lines (tenant_id, company_id, entry_id, account_id, debit, credit) VALUES ($1,$2,$3,$4,$5,$6)', [co.tenant, co.id, je.rows[0].id, await acc(code), d, cr]);
      }
      await q(`UPDATE journal_entries SET status='posted', posted_at=now() WHERE id=$1`, [je.rows[0].id]);
    }

    const pwd = await hash(SEED.password);
    for (const u of SEED_USERS) {
      const r = await q('INSERT INTO users (tenant_id, email, name, password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [SEED.tenant, u.email, u.name, pwd]);
      for (const [k, role] of Object.entries(u.roles)) {
        await q('INSERT INTO user_company_roles (user_id, company_id, tenant_id, role) VALUES ($1,$2,$3,$4)', [r.rows[0].id, k === 'A' ? SEED.companyA : SEED.companyB, SEED.tenant, role]);
      }
    }
    await q('COMMIT');
    console.log('✓ Seed aplicado: tenant demo, 2 empresas, 6 usuarios (clave Demo123!)');
  } catch (e) {
    await q('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
}

import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seed().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
