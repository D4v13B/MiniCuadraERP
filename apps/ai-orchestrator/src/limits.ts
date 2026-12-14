import { Redis } from 'ioredis';
import { withTenantTx, sql } from '@cuadra/db';
import { env } from './env.js';

/** BR-AI-004 — solicitudes por minuto por usuario (Redis si está disponible; si no, memoria). */
let redis: Redis | null | undefined;
async function getRedis(): Promise<Redis | null> {
  if (redis !== undefined) return redis;
  if (!env.redisUrl) return (redis = null);
  const r = new Redis(env.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 500, enableOfflineQueue: false });
  r.on('error', () => {});
  try {
    await r.connect();
    redis = r;
  } catch {
    redis = null;
  }
  return redis;
}

const memory = new Map<string, { count: number; reset: number }>();

export async function hitRateLimit(userId: string, limit = env.requestsPerMinute): Promise<{ allowed: boolean; backend: 'redis' | 'memory' }> {
  const key = `ai:rl:${userId}:${Math.floor(Date.now() / 60_000)}`;
  const r = await getRedis().catch(() => null);
  if (r) {
    try {
      const res = await r.multi().incr(key).expire(key, 61).exec();
      const n = Number(res?.[0]?.[1] ?? 0);
      return { allowed: n <= limit, backend: 'redis' };
    } catch {
      /* Redis caído: se usa el contador en memoria */
    }
  }
  const now = Date.now();
  const cur = memory.get(key) ?? { count: 0, reset: now + 60_000 };
  cur.count++;
  memory.set(key, cur);
  for (const [k, v] of memory) if (v.reset < now) memory.delete(k);
  return { allowed: cur.count <= limit, backend: 'memory' };
}

export function resetRateLimits() {
  memory.clear();
}

/** BR-AI-004 — tokens por día por tenant (persistido en ai_usage con RLS). */
export async function tokensUsedToday(tenantId: string): Promise<number> {
  const r = await withTenantTx({ tenantId }, (t) => t.execute(sql`SELECT tokens FROM ai_usage WHERE day = current_date`));
  return Number(r.rows[0]?.tokens ?? 0);
}

export async function addTokens(tenantId: string, tokens: number) {
  if (!tokens) return;
  await withTenantTx({ tenantId }, (t) =>
    t.execute(sql`INSERT INTO ai_usage (tenant_id, day, tokens) VALUES (${tenantId}, current_date, ${tokens})
                  ON CONFLICT (tenant_id, day) DO UPDATE SET tokens = ai_usage.tokens + EXCLUDED.tokens`),
  );
}

export async function closeLimits() {
  if (redis) await redis.quit().catch(() => {});
  redis = undefined;
}
