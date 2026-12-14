import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import path from 'node:path';
import pg from 'pg';
import { createApp } from '@cuadra/bussiness-api/app';
import { closeDb, SEED, DATABASE_URL_OWNER } from '@cuadra/db';
import { allowedTools, permissionsForRole } from '@cuadra/shared';

let api: Server, mcp: Server, ai: Server;
let apiUrl = '', aiUrl = '';
const FIXTURES = path.resolve(__dirname, 'fixtures/guides');
type Ev = { event: string; data: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

const tokens = new Map<string, string>();
async function token(email: string) {
  if (tokens.has(email)) return tokens.get(email)!;
  const r = await fetch(`${apiUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: SEED.password }) });
  const t = (await r.json()).accessToken as string;
  tokens.set(email, t);
  return t;
}

/** Consume el SSE y devuelve la lista de eventos. */
async function chat(tok: string, message: string, conversationId?: string): Promise<{ status: number; events: Ev[] }> {
  const r = await fetch(`${aiUrl}/api/ai/chat`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify({ message, conversationId }) });
  if (!r.ok) return { status: r.status, events: [] };
  const text = await r.text();
  const events = text
    .split('\n\n')
    .filter(Boolean)
    .map((b) => ({ event: /event: (.+)/.exec(b)![1], data: JSON.parse(/data: (.+)/.exec(b)![1]) }));
  return { status: r.status, events };
}

const post = async (url: string, tok: string) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${tok}` } });

beforeAll(async () => {
  process.env.AI_PROVIDER = 'fake';
  process.env.REDIS_URL = '';
  process.env.AI_REQUESTS_PER_MINUTE = '6';
  api = createApp().listen(0);
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  process.env.API_BASE_URL = apiUrl;
  const { createMcpApp } = await import('@cuadra/mcp/http');
  mcp = createMcpApp().listen(0);
  process.env.MCP_URL = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp`;
  const { createAiApp } = await import('../src/app.js');
  ai = createAiApp().listen(0);
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
  const { ingest } = await import('../src/rag.js');
  await ingest(FIXTURES, SEED.tenant);
});

afterAll(async () => {
  const c = new pg.Client({ connectionString: DATABASE_URL_OWNER });
  await c.connect();
  await c.query(`DELETE FROM ai_documents WHERE tenant_id = $1 AND source IN ('ventas.md','contabilidad.md')`, [SEED.tenant]);
  await c.end();
  const { closeLimits } = await import('../src/limits.js');
  await closeLimits();
  api?.close();
  mcp?.close();
  ai?.close();
  await closeDb();
});

describe('ai-orchestrator (SPEC-06)', () => {
  it('AC-AI-001 el operador no recibe invoice_sales_order entre sus tools', () => {
    const t = allowedTools(permissionsForRole('operador'));
    expect(t).not.toContain('invoice_sales_order');
    expect(t).not.toContain('get_trial_balance');
  });

  it('AC-AI-004 RAG: recupera la sección de facturación y emite citation', async () => {
    const r = await chat(await token('vendedor@demo.pa'), '¿Cómo se factura un pedido?');
    expect(r.status).toBe(200);
    const cites = r.events.filter((e) => e.event === 'citation');
    expect(cites.length).toBeGreaterThan(0);
    expect(cites[0].data.heading).toContain('Cómo facturar un pedido');
    expect(r.events.at(-1)!.event).toBe('done');
  });

  it('la ingesta es idempotente', async () => {
    const { ingest } = await import('../src/rag.js');
    expect(await ingest(FIXTURES, SEED.tenant)).toMatchObject({ documents: 0, skipped: 2 });
  });

  it('AC-AI-002 la escritura queda pendiente y solo se ejecuta al aprobar, con canal ai', async () => {
    const tok = await token('vendedor@demo.pa');
    const name = `panadería prueba ${Date.now()}`;
    const r = await chat(tok, `Crea el cliente ${name}`);
    const proposed = r.events.find((e) => e.event === 'tool_proposed');
    expect(proposed?.data.tool).toBe('create_third_party');

    const search = async () =>
      (await fetch(`${apiUrl}/api/v1/third-parties?q=${encodeURIComponent(name)}&limit=50`, { headers: { Authorization: `Bearer ${tok}` } }).then((x) => x.json())).data as Array<{ id: string; name: string }>;
    expect(await search()).toHaveLength(0); // todavía no se ejecutó

    const ok = await (await post(`${aiUrl}/api/ai/tool-calls/${proposed!.data.id}/approve`, tok)).json();
    expect(ok.status).toBe('executed');
    const created = (await search())[0];
    expect(created).toBeDefined();

    expect((await post(`${aiUrl}/api/ai/tool-calls/${proposed!.data.id}/approve`, tok)).status).toBe(409);

    const admin = await token('admin@demo.pa');
    const log = await fetch(`${apiUrl}/api/v1/audit-log?entity=third_party&channel=ai&limit=50`, { headers: { Authorization: `Bearer ${admin}` } }).then((x) => x.json());
    expect(log.data.some((a: { entityId: string }) => a.entityId === created.id)).toBe(true);
  });

  it('otro usuario no puede aprobar una acción ajena (RLS por usuario)', async () => {
    const r = await chat(await token('vendedor@demo.pa'), 'Crea el cliente Ajeno Uno');
    const id = r.events.find((e) => e.event === 'tool_proposed')!.data.id;
    expect((await post(`${aiUrl}/api/ai/tool-calls/${id}/approve`, await token('admin@demo.pa'))).status).toBe(404);
    const rej = await (await post(`${aiUrl}/api/ai/tool-calls/${id}/reject`, await token('vendedor@demo.pa'))).json();
    expect(rej.status).toBe('rejected');
  });

  it('AC-AI-003 vía orquestador: el vendedor no tiene la tool de balance y no se invoca', async () => {
    const r = await chat(await token('vendedor@demo.pa'), 'Dame el balance de prueba');
    expect(r.events.some((e) => e.event === 'tool_call' && e.data.tool === 'get_trial_balance')).toBe(false);
  });

  it('el contador sí consulta el balance vía MCP', async () => {
    const r = await chat(await token('contador@demo.pa'), 'Dame el balance de prueba');
    expect(r.events.find((e) => e.event === 'tool_result')?.data).toMatchObject({ tool: 'get_trial_balance', ok: true });
  });

  it('historial de conversaciones aislado por usuario', async () => {
    const tok = await token('cajero@demo.pa');
    const r = await chat(tok, '¿Cómo se cierra un periodo?');
    const convId = r.events[0].data.conversationId;
    const mine = await fetch(`${aiUrl}/api/ai/conversations/${convId}`, { headers: { Authorization: `Bearer ${tok}` } });
    expect(mine.status).toBe(200);
    expect((await mine.json()).messages).toHaveLength(2);
    const theirs = await fetch(`${aiUrl}/api/ai/conversations/${convId}`, { headers: { Authorization: `Bearer ${await token('admin@demo.pa')}` } });
    expect(theirs.status).toBe(404);
  });

  it('sin JWT → 401', async () => {
    const r = await fetch(`${aiUrl}/api/ai/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"hola"}' });
    expect(r.status).toBe(401);
  });

  it('AC-AI-005 límite de solicitudes por minuto → 429', async () => {
    const tok = await token('operador@demo.pa');
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) statuses.push((await chat(tok, `hola ${i}`)).status);
    expect(statuses).toContain(429);
    expect(statuses.slice(0, 6).every((s) => s === 200)).toBe(true);
  });

  it('F3 argumentos inválidos (nombre de 1 carácter) no generan acción pendiente', async () => {
    const r = await chat(await token('vendedor@demo.pa'), 'Crea el cliente x');
    expect(r.events.some((e) => e.event === 'tool_proposed')).toBe(false);
  });

  it('F1 límite diario de tokens por tenant → 429', async () => {
    const c = new pg.Client({ connectionString: DATABASE_URL_OWNER });
    await c.connect();
    const prev = await c.query('SELECT tokens FROM ai_usage WHERE tenant_id = $1 AND day = current_date', [SEED.tenant]);
    await c.query(`INSERT INTO ai_usage (tenant_id, day, tokens) VALUES ($1, current_date, 10000000) ON CONFLICT (tenant_id, day) DO UPDATE SET tokens = 10000000`, [SEED.tenant]);
    try {
      const r = await chat(await token('admin@demo.pa'), 'hola');
      expect(r.status).toBe(429);
    } finally {
      await c.query('UPDATE ai_usage SET tokens = $2 WHERE tenant_id = $1 AND day = current_date', [SEED.tenant, prev.rows[0]?.tokens ?? 0]);
      await c.end();
    }
  });
});
