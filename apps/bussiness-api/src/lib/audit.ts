import { auditLog, type Tx } from '@cuadra/db';
import type { RequestContext } from './context.js';

/** BR-AUD-001 — registra una mutación en audit_log dentro de la misma transacción. */
export async function audit(
  t: Tx,
  ctx: RequestContext,
  action: string,
  entity: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
) {
  await t.insert(auditLog).values({
    tenantId: ctx.tenantId,
    companyId: ctx.companyId,
    userId: ctx.userId,
    channel: ctx.channel,
    action,
    entity,
    entityId,
    before: (before ?? null) as never,
    after: (after ?? null) as never,
    requestId: ctx.requestId,
  });
}
