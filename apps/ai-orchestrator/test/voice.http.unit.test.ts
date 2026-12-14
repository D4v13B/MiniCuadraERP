/**
 * Rutas /api/ai/voice/* sin Postgres ni MCP: /auth/me lo sirve un stub local y la BD apunta a un
 * puerto cerrado. Cubre las partes de AC-AI-007 y AC-AI-009 que se deciden ANTES de tocar BD o MCP.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const SECRET = 'secreto-de-prueba-unitaria-0123456789abcdef';
process.env.DATABASE_URL = 'postgres://nadie:nada@127.0.0.1:1/ninguna';
process.env.DATABASE_URL_OWNER = 'postgres://nadie:nada@127.0.0.1:1/ninguna';
process.env.AI_PROVIDER = 'fake';
process.env.OPENAI_API_KEY = '';
process.env.JWT_SECRET = SECRET;
process.env.REDIS_URL = '';
process.env.MCP_URL = 'http://127.0.0.1:1/mcp';
process.env.AI_REQUESTS_PER_MINUTE = '1000';

const { signAccessToken } = await import('@cuadra/bussiness-api/auth');
const { permissionsForRole } = await import('@cuadra/shared');

const USERS: Record<string, { id: string; perms: string[] }> = {
  'sin-ia@prueba.pa': { id: '00000000-0000-4000-8000-0000000000e1', perms: permissionsForRole('operador').filter((p) => p !== 'ai:use') },
  'operador@prueba.pa': { id: '00000000-0000-4000-8000-0000000000e2', perms: permissionsForRole('operador') },
  'vendedor@prueba.pa': { id: '00000000-0000-4000-8000-0000000000e3', perms: permissionsForRole('vendedor') },
};
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const COMPANY = '00000000-0000-4000-8000-0000000000f2';

let stub: Server, ai: Server, aiUrl = '';
let voice: typeof import('../src/voice.js');
let fake: InstanceType<typeof import('../src/voice.js').FakeVoiceProvider>;

beforeAll(async () => {
  const s = express();
  s.get('/api/v1/auth/me', async (req, res) => {
    const { verifyAccessToken } = await import('@cuadra/bussiness-api/auth');
    const claims = await verifyAccessToken(String(req.header('authorization')).slice(7), SECRET);
    const u = USERS[claims.email];
    res.json({ user: { id: u.id, name: claims.email }, tenantId: TENANT, activeCompanyId: COMPANY, companies: [{ id: COMPANY, name: 'Demo' }], role: 'x', permissions: u.perms });
  });
  stub = s.listen(0);
  process.env.API_BASE_URL = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  voice = await import('../src/voice.js');
  fake = new voice.FakeVoiceProvider();
  voice.setVoiceProvider(fake);
  const { createAiApp } = await import('../src/app.js');
  ai = createAiApp().listen(0);
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
});

afterAll(() => {
  voice.setVoiceClock(null);
  stub?.close();
  ai?.close();
});

const tok = (email: string) => signAccessToken({ sub: USERS[email].id, tid: TENANT, email }, SECRET);
const post = async (path: string, email: string | null, body: unknown) =>
  fetch(`${aiUrl}/api/ai${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(email ? { Authorization: `Bearer ${await tok(email)}` } : {}) },
    body: JSON.stringify(body),
  });

describe('rutas de voz sin BD', () => {
  it('AC-AI-007 (parte 1): sin ai:use → 403 y no se llama al proveedor de voz', async () => {
    const r = await post('/voice/session', 'sin-ia@prueba.pa', { sdp: 'v=0 offer de prueba' });
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe('forbidden');
    expect(fake.requests).toHaveLength(0);
  });

  it('sin JWT → 401', async () => {
    expect((await post('/voice/session', null, { sdp: 'v=0 offer de prueba' })).status).toBe(401);
  });

  it('body inválido → 400 validation_error', async () => {
    expect((await post('/voice/session', 'operador@prueba.pa', {})).status).toBe(400);
    expect((await post('/voice/tool-call', 'operador@prueba.pa', { sessionId: 'x' })).status).toBe(400);
    expect(fake.requests).toHaveLength(0);
  });

  it('AC-AI-009 (parte 1): sesión de más de 600 s → 409 invalid_state, sin ejecutar la tool', async () => {
    let now = Date.now();
    voice.setVoiceClock(() => now);
    const conv = '00000000-0000-4000-8000-00000000c0c0';
    const me = { authorization: '', userId: USERS['vendedor@prueba.pa'].id, tenantId: TENANT, companyId: COMPANY, companyName: 'Demo', userName: 'v', role: 'vendedor', permissions: USERS['vendedor@prueba.pa'].perms };
    voice.registerVoiceSession(me, 'live_vencida', conv, []);
    now += 600_001;
    // MCP_URL y la BD apuntan a puertos cerrados: si se intentara ejecutar la tool la respuesta sería 502
    const r = await post('/voice/tool-call', 'vendedor@prueba.pa', { sessionId: 'live_vencida', conversationId: conv, callId: 'call_1', name: 'get_stock', arguments: '{}' });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('invalid_state');
  });

  it('sesión de otro usuario → 404 not_found', async () => {
    const conv = '00000000-0000-4000-8000-00000000c0c1';
    const me = { authorization: '', userId: USERS['vendedor@prueba.pa'].id, tenantId: TENANT, companyId: COMPANY, companyName: 'Demo', userName: 'v', role: 'vendedor', permissions: [] };
    voice.registerVoiceSession(me, 'live_ajena', conv, []);
    const r = await post('/voice/tool-call', 'operador@prueba.pa', { sessionId: 'live_ajena', conversationId: conv, callId: 'call_1', name: 'get_stock', arguments: '{}' });
    expect(r.status).toBe(404);
    const t = await post('/voice/transcript', 'operador@prueba.pa', { sessionId: 'live_ajena', conversationId: conv, turns: [{ role: 'user', text: 'hola', at: new Date().toISOString() }] });
    expect(t.status).toBe(404);
  });
});
