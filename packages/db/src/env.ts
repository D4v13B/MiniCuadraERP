import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: path.join(root, '.env'), quiet: true } as never);

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta ${name} (copie .env.example a .env)`);
  return v;
}
function url(user: string, pwdVar: string) {
  const host = process.env.DB_HOST ?? 'localhost';
  const port = process.env.DB_PORT ?? '5433';
  const name = process.env.DB_NAME ?? 'cuadra';
  return `postgres://${user}:${encodeURIComponent(required(pwdVar))}@${host}:${port}/${name}`;
}
export const DATABASE_URL = process.env.DATABASE_URL ?? url('cuadra_app', 'DB_APP_PASSWORD');
export const DATABASE_URL_OWNER = process.env.DATABASE_URL_OWNER ?? url('cuadra_owner', 'DB_OWNER_PASSWORD');
export const DB_APP_PASSWORD = process.env.DB_APP_PASSWORD;
export const REPO_ROOT = root;
