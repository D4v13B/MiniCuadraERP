import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: path.join(root, '.env'), quiet: true } as never);

export const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://cuadra_app:cuadra_app@localhost:5433/cuadra';
export const DATABASE_URL_OWNER =
  process.env.DATABASE_URL_OWNER ?? 'postgres://cuadra_owner:cuadra_owner@localhost:5433/cuadra';
export const REPO_ROOT = root;
