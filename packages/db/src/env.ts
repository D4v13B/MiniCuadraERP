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
export const DATABASE_URL = required('DATABASE_URL');
export const DATABASE_URL_OWNER = required('DATABASE_URL_OWNER');
export const REPO_ROOT = root;
