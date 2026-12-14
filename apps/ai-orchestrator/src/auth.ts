import type { RequestHandler } from 'express';
import { verifyAccessToken } from '@cuadra/bussiness-api/auth';
import { env } from './env.js';

export interface AiContext {
  authorization: string;
  userId: string;
  tenantId: string;
  companyId: string;
  companyName: string;
  userName: string;
  role: string;
  permissions: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ai: AiContext;
    }
  }
}

const problem = (status: number, code: string, detail: string) => ({ type: `https://cuadra.local/errors/${code}`, status, code, detail });

/** SPEC-06 paso 1: valida el JWT (misma librería que la API) y obtiene permisos efectivos de /auth/me. */
export const aiAuth: RequestHandler = async (req, res, next) => {
  const authorization = req.header('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    res.status(401).type('application/problem+json').json(problem(401, 'unauthorized', 'Se requiere un JWT de usuario'));
    return;
  }
  try {
    await verifyAccessToken(authorization.slice(7), env.jwtSecret);
  } catch {
    res.status(401).type('application/problem+json').json(problem(401, 'unauthorized', 'Token inválido o expirado'));
    return;
  }
  const headers: Record<string, string> = { Authorization: authorization };
  const company = req.header('x-company-id');
  if (company) headers['X-Company-Id'] = company;
  let r: Response;
  let me: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    r = await fetch(`${env.apiBaseUrl}/api/v1/auth/me`, { headers, signal: AbortSignal.timeout(10_000) });
    me = await r.json();
  } catch {
    res.status(502).type('application/problem+json').json(problem(502, 'api_unavailable', 'No se pudo validar la sesión con la API'));
    return;
  }
  if (!r.ok) {
    res.status(r.status).type('application/problem+json').json(me);
    return;
  }
  if (!me.permissions.includes('ai:use')) {
    res.status(403).type('application/problem+json').json(problem(403, 'forbidden', 'Requiere el permiso ai:use'));
    return;
  }
  req.ai = {
    authorization,
    userId: me.user.id,
    tenantId: me.tenantId,
    companyId: me.activeCompanyId,
    companyName: me.companies.find((c: { id: string }) => c.id === me.activeCompanyId)?.name ?? '',
    userName: me.user.name,
    role: me.role,
    permissions: me.permissions,
  };
  next();
};
