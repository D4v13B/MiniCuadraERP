import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env'), quiet: true } as never);

export const env = {
  apiBaseUrl: process.env.API_BASE_URL ?? 'http://localhost:4000',
  port: Number(process.env.MCP_PORT ?? 4200),
  internalToken: process.env.INTERNAL_SERVICE_TOKEN ?? '',
};
