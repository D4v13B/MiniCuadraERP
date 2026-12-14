import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import * as schema from './schema.js';
import { DATABASE_URL, DATABASE_URL_OWNER, REPO_ROOT } from './env.js';

// numeric → string por defecto; lo dejamos así y convertimos en servicios.
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface TenantContext {
  tenantId: string;
  companyId?: string | null;
  userId?: string | null;
}

let pool: pg.Pool | undefined;
let db: Db | undefined;

export function getPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: DATABASE_URL, max: 10 });
  return pool;
}

export function getDb(): Db {
  db ??= drizzle(getPool(), { schema });
  return db;
}

export async function closeDb() {
  await pool?.end();
  pool = undefined;
  db = undefined;
}

/**
 * ADR-03: toda operación de negocio corre en una transacción con el contexto RLS fijado
 * mediante set_config(..., true) (equivalente a SET LOCAL).
 */
export async function withTenantTx<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.tenant_id', ${ctx.tenantId}, true),
                 set_config('app.company_id', ${ctx.companyId ?? ''}, true),
                 set_config('app.user_id', ${ctx.userId ?? ''}, true)`,
    );
    return fn(tx);
  });
}

export { schema, sql, DATABASE_URL, DATABASE_URL_OWNER, REPO_ROOT };
export * from "./schema.js";
export * from "./seed-data.js";
