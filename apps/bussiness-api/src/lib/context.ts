import type { Permission, ModuleKey } from '@cuadra/shared';
import { withTenantTx, type Tx } from '@cuadra/db';
import type { Request } from 'express';
import { AppError } from './errors.js';

export type Channel = 'ui' | 'api_key' | 'mcp' | 'ai';

export interface RequestContext {
  requestId: string;
  userId: string;
  email: string;
  tenantId: string;
  companyId: string;
  role: string;
  permissions: Set<Permission>;
  planModules: Set<ModuleKey>;
  channel: Channel;
  authType: 'jwt' | 'api_key';
  apiKeyPermissions?: string[];
  apiKeyCompanyId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx: RequestContext;
    }
  }
}

/** Ejecuta fn en una transacción con el contexto RLS del request (ADR-03). */
export function tx<T>(req: Request, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!req.ctx?.companyId) throw new AppError(500, 'internal_error', 'Contexto no resuelto');
  return withTenantTx({ tenantId: req.ctx.tenantId, companyId: req.ctx.companyId, userId: req.ctx.userId }, fn);
}
