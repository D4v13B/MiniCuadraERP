import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { DATABASE_URL_OWNER } from '../src/env.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

export async function migrate(reset = false) {
  const client = new pg.Client({ connectionString: DATABASE_URL_OWNER });
  await client.connect();
  try {
    if (reset) {
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      console.log('↺ esquema reiniciado');
    }
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ ${file}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migración ${file} falló: ${(e as Error).message}`);
      }
    }
    // Contraseña del rol de aplicación desde el entorno (no versionada en SQL)
    const appPwd = process.env.CUADRA_APP_PASSWORD;
    if (appPwd) await client.query(`ALTER ROLE cuadra_app PASSWORD ${client.escapeLiteral(appPwd)}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate(process.argv.includes('--reset')).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
