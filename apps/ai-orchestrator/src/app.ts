import express, { type Response } from 'express';
import cors from 'cors';
import { ChatInput } from '@cuadra/shared';
import { withTenantTx, sql } from '@cuadra/db';
import { env } from './env.js';
import { aiAuth } from './auth.js';
import { runChat, decideToolCall } from './chat.js';
import { hitRateLimit, tokensUsedToday } from './limits.js';
import { getProvider } from './llm.js';

const problem = (res: Response, status: number, code: string, detail: string) =>
  res.status(status).type('application/problem+json').json({ type: `https://cuadra.local/errors/${code}`, status, code, detail });

export function createAiApp() {
  const app = express();
  app.use(cors({ origin: env.frontendUrl, credentials: true }));
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ai-orchestrator', provider: getProvider().name });
  });

  const r = express.Router();
  r.use(aiAuth);

  /** POST /api/ai/chat → text/event-stream */
  r.post('/chat', async (req, res) => {
    const parsed = ChatInput.safeParse(req.body);
    if (!parsed.success) return void problem(res, 400, 'validation_error', 'Mensaje inválido');
    const rl = await hitRateLimit(req.ai.userId);
    if (!rl.allowed) return void problem(res, 429, 'rate_limited', `Máximo ${env.requestsPerMinute} mensajes por minuto`);
    if ((await tokensUsedToday(req.ai.tenantId)) >= env.dailyTokenLimit) return void problem(res, 429, 'rate_limited', 'Se alcanzó el límite diario de tokens de IA del tenant');

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const emit = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      await runChat(req.ai, parsed.data, emit, abort.signal);
    } catch (e) {
      console.error('[ai] chat error', e);
      if (!abort.signal.aborted) emit('error', { code: 'ai_error', detail: 'No fue posible completar la respuesta del asistente' });
    }
    res.end();
  });

  r.get('/conversations', async (req, res) => {
    const rows = await withTenantTx({ tenantId: req.ai.tenantId, companyId: req.ai.companyId, userId: req.ai.userId }, (t) =>
      t.execute(sql`SELECT id, title, created_at FROM ai_conversations ORDER BY created_at DESC LIMIT 30`),
    );
    res.json({ data: rows.rows });
  });

  r.get('/conversations/:id', async (req, res) => {
    const ctx = { tenantId: req.ai.tenantId, companyId: req.ai.companyId, userId: req.ai.userId };
    const out = await withTenantTx(ctx, async (t) => {
      const c = await t.execute(sql`SELECT id, title, created_at FROM ai_conversations WHERE id = ${req.params.id}`);
      if (!c.rowCount) return null;
      const m = await t.execute(sql`SELECT role, content, citations, created_at FROM ai_messages WHERE conversation_id = ${req.params.id} ORDER BY created_at`);
      const tc = await t.execute(sql`SELECT id, tool, args, status, result, created_at FROM ai_tool_calls WHERE conversation_id = ${req.params.id} ORDER BY created_at`);
      return { ...c.rows[0], messages: m.rows, toolCalls: tc.rows };
    }).catch(() => null);
    if (!out) return void problem(res, 404, 'not_found', 'Conversación no encontrada');
    res.json(out);
  });

  for (const action of ['approve', 'reject'] as const) {
    r.post(`/tool-calls/:id/${action}`, async (req, res) => {
      if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) return void problem(res, 404, 'not_found', 'Acción no encontrada');
      const out = await decideToolCall(req.ai, String(req.params.id), action === 'approve');
      if ('error' in out) return void problem(res, out.error, out.error === 404 ? 'not_found' : 'invalid_state', out.error === 404 ? 'Acción no encontrada' : `La acción ya fue procesada (${(out as { status?: string }).status})`);
      res.json(out);
    });
  }

  r.get('/usage', async (req, res) => {
    res.json({ tokensToday: await tokensUsedToday(req.ai.tenantId), dailyLimit: env.dailyTokenLimit, requestsPerMinute: env.requestsPerMinute, provider: getProvider().name });
  });

  app.use('/api/ai', r);
  // F7: errores no controlados → problem+json sin detalles internos
  app.use((err: unknown, _req: express.Request, res: Response, _next: express.NextFunction) => {
    console.error('[ai] error no controlado', err);
    if (!res.headersSent) problem(res, 502, 'ai_unavailable', 'El servicio de IA no está disponible en este momento');
    else res.end();
  });
  return app;
}
