import '@cuadra/db'; // carga .env de la raíz

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

export const env = {
  port: Number(process.env.API_PORT ?? 4000),
  jwtSecret: req('JWT_SECRET', process.env.NODE_ENV === 'production' ? undefined : 'dev-secret-change-me-at-least-32-chars!!'),
  accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
  refreshDays: Number(process.env.JWT_REFRESH_TTL_DAYS ?? 7),
  internalToken: process.env.INTERNAL_SERVICE_TOKEN ?? 'dev-internal-token',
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
