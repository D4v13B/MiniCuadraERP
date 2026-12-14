/**
 * AC-AI-007..009 (SPEC-08, modo llamada) de punta a punta: API real + MCP real + Postgres,
 * con el VoiceProvider fake (no se llama a OpenAI). Requiere la BD de pruebas con la migración 003.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '@cuadra/bussiness-api/app';
import { closeDb, SEED } from '@cuadra/db';
import { allowedTools, permissionsForRole } from '@cuadra/shared';

const FAKE_KEY = 'sk-test-no-debe-filtrarse-0123456789';
let api: Server, mcp: Server, ai: Server;
let apiUrl = '', aiUrl = '';
let voice: typeof import('../src/voice.js');
let fake: InstanceType<typeof import('../src/voice.js').FakeVoiceProvider>;

const tokens = new Map<string, string>();
async function token(email: string) {
  if (tokens.has(email)) return tokens.get(email)!;
  const r = await fetch(`${apiUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: SEED.password }) });
  const t = (await r.json()).accessToken as string;
  tokens.set(email, t);
  return t;
}
const postAi = async (path: string, tok: string, body?: unknown) =>
  fetch(`${aiUrl}/api/ai${path}`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const getApi = async (path: string, tok: string) => (await fetch(`${apiUrl}/api/v1${path}`, { headers: { Authorization: `Bearer ${tok}` } })).json();
const SDP_OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';

beforeAll(async () => {
  process.env.AI_PROVIDER = 'fake';
  process.env.REDIS_URL = '';
  process.env.AI_REQUESTS_PER_MINUTE = '100';
  // Clave ficticia: se comprueba que nunca aparece en la respuesta (el proveedor fake no la usa)
  process.env.OPENAI_API_KEY = FAKE_KEY;
  api = createApp().listen(0);
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  process.env.API_BASE_URL = apiUrl;
  const { createMcpApp } = await import('@cuadra/mcp/http');
  mcp = createMcpApp().listen(0);
  process.env.MCP_URL = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp`;
  voice = await import('../src/voice.js');
  fake = new voice.FakeVoiceProvider();
  voice.setVoiceProvider(fake);
  const { createAiApp } = await import('../src/app.js');
  ai = createAiApp().listen(0);
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
});

afterAll(async () => {
  voice?.setVoiceClock(null);
  const { closeLimits } = await import('../src/limits.js');
  await closeLimits();
  api?.close();
  mcp?.close();
  ai?.close();
  await closeDb();
});

async function openSession(email: string) {
  const r = await postAi('/voice/session', await token(email), { sdp: SDP_OFFER });
  expect(r.status).toBe(201);
  return (await r.json()) as { sessionId: string; conversationId: string; sdp: string; expiresAt: string; tools: string[]; provider: string };
}

describe('modo llamada (SPEC-08)', () => {
  it('AC-AI-007 sesión con las tools del operador y sin exponer la clave', async () => {
    const before = fake.requests.length;
    const r = await postAi('/voice/session', await token('operador@demo.pa'), { sdp: SDP_OFFER });
    expect(r.status).toBe(201);
    const raw = await r.text();
    expect(raw).not.toContain(FAKE_KEY);
    const body = JSON.parse(raw);
    expect(body.sdp).toContain('fake-answer');
    expect(body.sessionId).toMatch(/^fake_/);
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(590_000);
    expect(Date.parse(body.expiresAt) - Date.now()).toBeLessThanOrEqual(600_000);

    expect(fake.requests.length).toBe(before + 1);
    const sent = fake.requests.at(-1)!;
    expect(sent.tools.map((t) => t.name).sort()).toEqual([...allowedTools(permissionsForRole('operador'))].sort());
    expect(sent.tools.map((t) => t.name)).not.toContain('invoice_sales_order');
    expect(sent.tools.every((t) => t.type === 'function' && typeof t.parameters === 'object')).toBe(true);
    expect(sent.instructions).toContain(voice.VOICE_RULES);
    expect(sent.sdp).toBe(SDP_OFFER);
    // La parte 403 sin ai:use se cubre en voice.http.unit.test.ts (ningún rol del seed carece de ai:use)
  });

  it('AC-AI-008 la escritura por voz queda pendiente; la lectura devuelve ok ≤ 6000', async () => {
    const tok = await token('vendedor@demo.pa');
    const s = await openSession('vendedor@demo.pa');
    const customer = (await getApi('/third-parties?kind=customer&limit=1', tok)).data[0];
    const product = (await getApi('/products?limit=1', tok)).data[0];
    const latest = async () => (await getApi('/sales/orders?limit=1', tok)).data[0]?.id as string | undefined;
    const lastBefore = await latest();

    const args = { customerId: customer.id, warehouseId: SEED.warehouseA, lines: [{ productId: product.id, quantity: 1 }] };
    const w = await postAi('/voice/tool-call', tok, { sessionId: s.sessionId, conversationId: s.conversationId, callId: 'call_w', name: 'create_sales_order', arguments: JSON.stringify(args) });
    expect(w.status).toBe(200);
    const pending = await w.json();
    expect(pending).toMatchObject({ status: 'pending_confirmation' });
    expect(pending.toolCallId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await latest()).toBe(lastBefore); // NO se llamó a la API de negocio

    const conv = await (await fetch(`${aiUrl}/api/ai/conversations/${s.conversationId}`, { headers: { Authorization: `Bearer ${tok}` } })).json();
    expect(conv.channel).toBe('voice');
    expect(conv.toolCalls.find((t: { id: string }) => t.id === pending.toolCallId)).toMatchObject({ tool: 'create_sales_order', status: 'pending' });

    const ok = await (await postAi(`/tool-calls/${pending.toolCallId}/approve`, tok)).json();
    expect(ok.status).toBe('executed');
    expect(await latest()).not.toBe(lastBefore);

    const rd = await postAi('/voice/tool-call', tok, { sessionId: s.sessionId, conversationId: s.conversationId, callId: 'call_r', name: 'get_stock', arguments: '{}' });
    const read = await rd.json();
    expect(read.status).toBe('ok');
    expect(read.output.length).toBeLessThanOrEqual(6000);

    const denied = await (await postAi('/voice/tool-call', tok, { sessionId: s.sessionId, conversationId: s.conversationId, callId: 'call_x', name: 'get_trial_balance', arguments: '{}' })).json();
    expect(denied).toMatchObject({ status: 'error', code: 'tool_not_allowed' });
  });

  it('AC-AI-009 sesión vencida → 409 y transcripción guardada con canal voice', async () => {
    const tok = await token('vendedor@demo.pa');
    let now = Date.now();
    voice.setVoiceClock(() => now);
    try {
      const old = await openSession('vendedor@demo.pa');
      now += 600_001;
      const r = await postAi('/voice/tool-call', tok, { sessionId: old.sessionId, conversationId: old.conversationId, callId: 'c1', name: 'get_stock', arguments: '{}' });
      expect(r.status).toBe(409);
      expect((await r.json()).code).toBe('invalid_state');

      const s = await openSession('vendedor@demo.pa');
      const t0 = new Date(now).toISOString();
      const t1 = new Date(now + 2000).toISOString();
      const tr = await postAi('/voice/transcript', tok, {
        sessionId: s.sessionId,
        conversationId: s.conversationId,
        turns: [
          { role: 'user', text: '¿Cuánto stock hay de monitores?', at: t0 },
          { role: 'assistant', text: 'Hay unos veinte monitores en la bodega principal.', at: t1 },
        ],
      });
      expect(tr.status).toBe(204);
      const conv = await (await fetch(`${aiUrl}/api/ai/conversations/${s.conversationId}`, { headers: { Authorization: `Bearer ${tok}` } })).json();
      expect(conv.channel).toBe('voice');
      expect(conv.messages).toHaveLength(2);
      expect(conv.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    } finally {
      voice.setVoiceClock(null);
    }
  });

  it('fallo del proveedor → 502 voice_provider_error', async () => {
    fake.fail = true;
    try {
      const r = await postAi('/voice/session', await token('vendedor@demo.pa'), { sdp: SDP_OFFER });
      expect(r.status).toBe(502);
      expect((await r.json()).code).toBe('voice_provider_error');
    } finally {
      fake.fail = false;
    }
  });
});
