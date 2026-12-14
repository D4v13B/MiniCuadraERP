import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '@cuadra/bussiness-api/app';
import { closeDb, SEED } from '@cuadra/db';

let apiServer: Server;
let mcpServer: Server;
let mcpUrl: URL;
let apiUrl: string;

const tokens = new Map<string, string>();
async function token(email: string) {
  if (tokens.has(email)) return tokens.get(email)!;
  const r = await fetch(`${apiUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: SEED.password }) });
  const t = (await r.json()).accessToken as string;
  tokens.set(email, t);
  return t;
}

async function client(headers: Record<string, string>) {
  const c = new Client({ name: 'test', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers } }));
  return c;
}

const parse = (r: { content: unknown }) => JSON.parse((r.content as Array<{ text: string }>)[0].text);

beforeAll(async () => {
  apiServer = createApp().listen(0);
  apiUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
  process.env.API_BASE_URL = apiUrl;
  const { createMcpApp } = await import('../src/http.js');
  mcpServer = createMcpApp().listen(0);
  mcpUrl = new URL(`http://127.0.0.1:${(mcpServer.address() as AddressInfo).port}/mcp`);
});

afterAll(async () => {
  apiServer?.close();
  mcpServer?.close();
  await closeDb();
});

describe('cuadra-mcp (SPEC-06)', () => {
  it('lista las 17 tools con anotaciones de solo lectura / destructiva', async () => {
    const c = await client({ Authorization: `Bearer ${await token('admin@demo.pa')}` });
    const { tools } = await c.listTools();
    expect(tools).toHaveLength(17);
    const inv = tools.find((t) => t.name === 'invoice_sales_order')!;
    expect(inv.annotations?.destructiveHint).toBe(true);
    expect(tools.find((t) => t.name === 'get_stock')!.annotations?.readOnlyHint).toBe(true);
    await c.close();
  });

  it('AC-AI-003 el vendedor recibe 403 de la API al pedir el balance de prueba vía MCP', async () => {
    const c = await client({ Authorization: `Bearer ${await token('vendedor@demo.pa')}` });
    const r = await c.callTool({ name: 'get_trial_balance', arguments: {} });
    expect(r.isError).toBe(true);
    expect(parse(r as never)).toMatchObject({ status: 403, code: 'forbidden' });
    await c.close();
  });

  it('el contador sí obtiene el balance de prueba', async () => {
    const c = await client({ Authorization: `Bearer ${await token('contador@demo.pa')}` });
    const r = await c.callTool({ name: 'get_trial_balance', arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(parse(r as never).totals.balanced).toBe(true);
    await c.close();
  });

  it('AC-INT-001 paridad: JWT, API key y MCP devuelven los mismos productos', async () => {
    const jwt = await token('admin@demo.pa');
    const viaJwt = await fetch(`${apiUrl}/api/v1/products?limit=50`, { headers: { Authorization: `Bearer ${jwt}` } }).then((r) => r.json());
    const k = await fetch(`${apiUrl}/api/v1/admin/api-keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Paridad', permissions: ['products:read'] }),
    }).then((r) => r.json());
    const viaKey = await fetch(`${apiUrl}/api/v1/products?limit=50`, { headers: { 'X-API-Key': k.secret } }).then((r) => r.json());
    const c = await client({ 'X-API-Key': k.secret });
    const viaMcp = parse((await c.callTool({ name: 'search_products', arguments: { limit: 50 } })) as never);
    await c.close();
    const ids = (x: { data: Array<{ id: string }> }) => x.data.map((p) => p.id);
    expect(ids(viaKey)).toEqual(ids(viaJwt));
    expect(ids(viaMcp)).toEqual(ids(viaJwt));
    expect(viaMcp.total).toBe(viaJwt.total);
  });

  it('AC-FC-004 las tools de predicción devuelven lo mismo que su endpoint con el mismo token', async () => {
    const jwt = await token('admin@demo.pa');
    const c = await client({ Authorization: `Bearer ${jwt}` });
    for (const [name, path, args] of [
      ['get_sales_forecast', '/reports/forecast/sales?horizon=60', { horizon: 60 }],
      ['get_stockout_forecast', '/reports/forecast/stockout', {}],
      ['get_cashflow_forecast', '/reports/forecast/cashflow', {}],
    ] as const) {
      const viaApi = await fetch(`${apiUrl}/api/v1${path}`, { headers: { Authorization: `Bearer ${jwt}` } }).then((r) => r.json());
      const r = await c.callTool({ name, arguments: args });
      expect(r.isError).toBeFalsy();
      expect(parse(r as never)).toEqual(viaApi);
    }
    const op = await client({ Authorization: `Bearer ${await token('operador@demo.pa')}` });
    const denied = await op.callTool({ name: 'get_sales_forecast', arguments: {} });
    expect(denied.isError).toBe(true);
    expect(parse(denied as never)).toMatchObject({ status: 403, code: 'forbidden' });
    await op.close();
    await c.close();
  });

  it('las escrituras vía MCP se auditan con canal "mcp"', async () => {
    const jwt = await token('vendedor@demo.pa');
    const c = await client({ Authorization: `Bearer ${jwt}` });
    const r = parse((await c.callTool({ name: 'create_third_party', arguments: { name: 'Cliente creado por MCP' } })) as never);
    await c.close();
    const admin = await token('admin@demo.pa');
    const log = await fetch(`${apiUrl}/api/v1/audit-log?entity=third_party&channel=mcp&limit=20`, { headers: { Authorization: `Bearer ${admin}` } }).then((x) => x.json());
    expect(log.data.some((a: { entityId: string }) => a.entityId === r.id)).toBe(true);
  });

  it('recurso cuadra://me refleja el contexto del usuario', async () => {
    const c = await client({ Authorization: `Bearer ${await token('operador@demo.pa')}` });
    const res = await c.readResource({ uri: 'cuadra://me' });
    const me = JSON.parse((res.contents[0] as { text: string }).text);
    expect(me.role).toBe('operador');
    await c.close();
  });

  it('sin credenciales → 401', async () => {
    const r = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    expect(r.status).toBe(401);
  });

  it('AC-AI-006 cuadra-mcp no depende de la base de datos', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
    expect(Object.keys(pkg.dependencies)).not.toContain('@cuadra/db');
    expect(Object.keys(pkg.dependencies)).not.toContain('pg');
    const src = fs.readdirSync(path.resolve(__dirname, '../src')).map((f) => fs.readFileSync(path.resolve(__dirname, '../src', f), 'utf8')).join('\n');
    expect(src).not.toMatch(/from ['"](@cuadra\/db|pg|drizzle-orm)/);
  });
});

describe('Correcciones de la revisión del PR #16', () => {
  it('un cliente externo no puede marcar el canal "ai" (sin token interno)', async () => {
    const jwt = await token('vendedor@demo.pa');
    const c = await client({ Authorization: `Bearer ${jwt}`, 'X-Cuadra-Channel': 'ai', 'X-Cuadra-Internal': 'adivinado' });
    const r = parse((await c.callTool({ name: 'create_third_party', arguments: { name: 'Intento canal ai' } })) as never);
    await c.close();
    const admin = await token('admin@demo.pa');
    const log = await fetch(`${apiUrl}/api/v1/audit-log?entity=third_party&limit=50`, { headers: { Authorization: `Bearer ${admin}` } }).then((x) => x.json());
    expect(log.data.find((a: { entityId: string }) => a.entityId === r.id).channel).toBe('mcp');
  });

  it('uuid malformado es rechazado antes de llamar a la API', async () => {
    const c = await client({ Authorization: `Bearer ${await token('vendedor@demo.pa')}` });
    const r = await c.callTool({ name: 'confirm_sales_order', arguments: { orderId: '../../admin/api-keys' } }).catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }));
    expect(r.isError).toBe(true);
    await c.close();
  });

  it('aislamiento entre empresas vía MCP: vendedor de A no opera en B', async () => {
    const c = await client({ Authorization: `Bearer ${await token('vendedor@demo.pa')}`, 'X-Company-Id': SEED.companyB });
    const r = await c.callTool({ name: 'search_products', arguments: {} });
    expect(r.isError).toBe(true);
    expect(parse(r as never)).toMatchObject({ status: 403, code: 'company_not_allowed' });
    await c.close();
  });

  it('errores de infraestructura no filtran detalles internos', async () => {
    const { toolError } = await import('../src/server.js');
    const out = toolError(new Error('connect ECONNREFUSED 10.0.0.5:4000'));
    expect(out.content[0].text).not.toContain('10.0.0.5');
    expect(JSON.parse(out.content[0].text).code).toBe('upstream_unavailable');
  });
});
