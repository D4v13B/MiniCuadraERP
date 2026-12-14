import '@cuadra/db'; // carga .env de la raíz
import { randomBytes } from 'node:crypto';

const isProd = process.env.NODE_ENV === 'production';

/** Secreto obligatorio: en desarrollo/test se genera uno aleatorio por proceso si falta (nunca un valor fijo). */
function secret(name: string, minLength = 32): string {
  const v = process.env[name];
  if (v) {
    if (v.length < minLength) throw new Error(`${name} debe tener al menos ${minLength} caracteres`);
    return v;
  }
  if (isProd) throw new Error(`Falta la variable de entorno ${name}`);
  const generated = randomBytes(32).toString('hex');
  process.env[name] = generated; // visible para pruebas del mismo proceso
  console.warn(`⚠ ${name} no definida: se generó un valor aleatorio temporal (ejecute pnpm setup:env)`);
  return generated;
}

export const env = {
  port: Number(process.env.API_PORT ?? 4000),
  jwtSecret: secret('JWT_SECRET'),
  accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
  refreshDays: Number(process.env.JWT_REFRESH_TTL_DAYS ?? 7),
  internalToken: secret('INTERNAL_SERVICE_TOKEN'),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  smtp: {
    host: process.env.SMTP_HOST ?? 'localhost',
    port: Number(process.env.SMTP_PORT ?? 1026),
    from: process.env.SMTP_FROM ?? 'CuadraERP <no-reply@cuadra.local>',
  },
  oidc: {
    issuer: process.env.OIDC_ISSUER,
    clientId: process.env.OIDC_CLIENT_ID,
    clientSecret: process.env.OIDC_CLIENT_SECRET,
    redirectUri: process.env.OIDC_REDIRECT_URI ?? 'http://localhost:4000/api/v1/auth/oidc/callback',
  },
};
