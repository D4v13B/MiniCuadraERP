import { afterAll, describe, expect, it } from 'vitest';
import { closeDb, sql, withTenantTx } from '@cuadra/db';
import { api, as, login, SEED } from './helpers.js';

afterAll(closeDb);

describe('Auth (SPEC-07)', () => {
  it('login correcto devuelve tokens y /me con permisos del rol', async () => {
    const s = await as('vendedor@demo.pa');
    const me = await s.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.role).toBe('vendedor');
    expect(me.body.permissions).toContain('sales:invoice:create');
    expect(me.body.permissions).not.toContain('accounting:journal:post');
    expect(me.body.companies).toHaveLength(1);
  });

  it('login incorrecto no revela si el usuario existe', async () => {
    const a = await api().post('/api/v1/auth/login').send({ email: 'nadie@demo.pa', password: 'x' });
    const b = await api().post('/api/v1/auth/login').send({ email: 'admin@demo.pa', password: 'x' });
    expect(a.status).toBe(401);
    expect(b.body.detail).toBe(a.body.detail);
  });

  it('refresh token rota y no se puede reutilizar', async () => {
    const r = await api().post('/api/v1/auth/login').send({ email: 'cajero@demo.pa', password: SEED.password });
    const r1 = await api().post('/api/v1/auth/refresh').send({ refreshToken: r.body.refreshToken });
    expect(r1.status).toBe(200);
    const r2 = await api().post('/api/v1/auth/refresh').send({ refreshToken: r.body.refreshToken });
    expect(r2.status).toBe(401);
  });

  it('AC-RBAC-003 sin credenciales → 401 problem+json', async () => {
    const r = await api().get('/api/v1/products');
    expect(r.status).toBe(401);
    expect(r.headers['content-type']).toMatch(/problem\+json/);
    expect(r.body.code).toBe('unauthorized');
  });
});

describe('Multi-tenant (TEN)', () => {
  it('AC-TEN-001 un tercero de la empresa B no es visible desde A (404)', async () => {
    const b = await as('vendedor.b@demo.pa', SEED.companyB);
    const list = await b.get('/api/v1/third-parties?limit=1');
    const idB = list.body.data[0].id;
    const a = await as('vendedor@demo.pa');
    const r = await a.get(`/api/v1/third-parties/${idB}`);
    expect(r.status).toBe(404);
  });

  it('AC-TEN-002 empresa no asignada → 403 company_not_allowed', async () => {
    const s = await as('vendedor@demo.pa', SEED.companyB);
    const r = await s.get('/api/v1/products');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('company_not_allowed');
  });

  it('AC-TEN-002 empresa de otro tenant → 403', async () => {
    const s = await as('admin@demo.pa', SEED.companyOther);
    expect((await s.get('/api/v1/products')).status).toBe(403);
  });

  it('AC-TEN-004 módulo fuera del plan → 403; contratado pero no implementado → 501', async () => {
    const s = await as('admin@demo.pa');
    const r = await s.get('/api/v1/modules/restaurant');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('module_not_in_plan');
    const p = await s.get('/api/v1/modules/projects');
    expect(p.status).toBe(501);
  });

  it('el admin cambia de empresa con X-Company-Id', async () => {
    const a = await as('admin@demo.pa', SEED.companyA);
    const b = await as('admin@demo.pa', SEED.companyB);
    const ia = (await a.get('/api/v1/third-parties')).body.data.map((x: { id: string }) => x.id);
    const ib = (await b.get('/api/v1/third-parties')).body.data.map((x: { id: string }) => x.id);
    expect(ia.some((id: string) => ib.includes(id))).toBe(false);
  });
});

describe('RBAC y API keys', () => {
  it('AC-RBAC-001 (parcial) el vendedor no lee la auditoría', async () => {
    const s = await as('vendedor@demo.pa');
    const r = await s.get('/api/v1/audit-log');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('forbidden');
  });

  it('AC-RBAC-002 API key con products:read no puede crear productos', async () => {
    const admin = await as('admin@demo.pa');
    const k = await admin.post('/api/v1/admin/api-keys', { name: 'Integración lectura', permissions: ['products:read'] });
    expect(k.status).toBe(201);
    expect(k.body.secret).toMatch(/^ck_[A-Za-z0-9]{8}_/);
    const read = await api().get('/api/v1/products').set('X-API-Key', k.body.secret);
    expect(read.status).toBe(200);
    const write = await api().post('/api/v1/products').set('X-API-Key', k.body.secret).send({ sku: 'K-1', name: 'Desde key', unitPrice: 1 });
    expect(write.status).toBe(403);
    // revocada → 401
    await admin.delete(`/api/v1/admin/api-keys/${k.body.id}`);
    expect((await api().get('/api/v1/products').set('X-API-Key', k.body.secret)).status).toBe(401);
  });

  it('BR-RBAC-003 no se pueden delegar permisos que no se tienen', async () => {
    const op = await as('operador@demo.pa');
    // el operador no tiene admin:api_keys
    expect((await op.post('/api/v1/admin/api-keys', { name: 'x', permissions: ['products:read'] })).status).toBe(403);
  });

  it('validación Zod → 400 con detalle', async () => {
    const s = await as('vendedor@demo.pa');
    const r = await s.post('/api/v1/third-parties', { name: 'X' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('validation_error');
  });
});

describe('Auditoría (AUD)', () => {
  it('AC-AUD-001 canal ui vs api_key', async () => {
    const admin = await as('admin@demo.pa');
    const k = await admin.post('/api/v1/admin/api-keys', { name: 'Integración terceros', permissions: ['third_parties:write'] });
    const viaUi = await admin.post('/api/v1/third-parties', { name: 'Cliente vía UI' });
    const viaKey = await api().post('/api/v1/third-parties').set('X-API-Key', k.body.secret).send({ name: 'Cliente vía API key' });
    expect(viaKey.status).toBe(201);
    const rows = await withTenantTx({ tenantId: SEED.tenant, companyId: SEED.companyA }, (t) =>
      t.execute(sql`SELECT entity_id, channel FROM audit_log WHERE entity_id IN (${viaUi.body.id}, ${viaKey.body.id})`),
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.entity_id, r.channel]));
    expect(byId[viaUi.body.id]).toBe('ui');
    expect(byId[viaKey.body.id]).toBe('api_key');
  });

  it('AC-AUD-003 X-Cuadra-Channel sin token interno no se acepta', async () => {
    const token = await login('vendedor@demo.pa');
    const r = await api()
      .post('/api/v1/third-parties')
      .set({ Authorization: `Bearer ${token}`, 'X-Cuadra-Channel': 'ai' })
      .send({ name: 'Intento de falsear canal' });
    const ch = await withTenantTx({ tenantId: SEED.tenant, companyId: SEED.companyA }, (t) =>
      t.execute(sql`SELECT channel FROM audit_log WHERE entity_id = ${r.body.id}`),
    );
    expect(ch.rows[0].channel).toBe('ui');
  });

  it('con el token interno, el canal ai sí se registra', async () => {
    const token = await login('vendedor@demo.pa');
    const r = await api()
      .post('/api/v1/third-parties')
      .set({ Authorization: `Bearer ${token}`, 'X-Cuadra-Channel': 'ai', 'X-Cuadra-Internal': process.env.INTERNAL_SERVICE_TOKEN! })
      .send({ name: 'Creado por el asistente' });
    const ch = await withTenantTx({ tenantId: SEED.tenant, companyId: SEED.companyA }, (t) =>
      t.execute(sql`SELECT channel FROM audit_log WHERE entity_id = ${r.body.id}`),
    );
    expect(ch.rows[0].channel).toBe('ai');
  });
});

describe('OpenAPI', () => {
  it('publica la spec generada desde Zod con los permisos', async () => {
    const r = await api().get('/api/v1/openapi.json');
    expect(r.status).toBe(200);
    expect(r.body.paths['/api/v1/third-parties'].post.description).toContain('third_parties:write');
  });
});


describe('Correcciones de la revisión del PR #14', () => {
  it('PATCH vacío → 400 (no 500)', async () => {
    const s = await as('admin@demo.pa');
    const p = (await s.get('/api/v1/products?limit=1')).body.data[0];
    const r = await s.patch(`/api/v1/products/${p.id}`, {});
    expect(r.status).toBe(400);
  });

  it('PATCH de producto se audita con before/after', async () => {
    const s = await as('admin@demo.pa');
    const p = (await s.get('/api/v1/products?q=TEC-101')).body.data[0];
    const r = await s.patch(`/api/v1/products/${p.id}`, { name: 'Teclado inalámbrico ES' });
    expect(r.status).toBe(200);
    const a = await withTenantTx({ tenantId: SEED.tenant, companyId: SEED.companyA }, (t) =>
      t.execute(sql`SELECT before->>'name' AS b, after->>'name' AS a FROM audit_log WHERE entity_id = ${p.id} AND action = 'update' ORDER BY id DESC LIMIT 1`),
    );
    expect(a.rows[0]).toEqual({ b: p.name, a: 'Teclado inalámbrico ES' });
    await s.patch(`/api/v1/products/${p.id}`, { name: p.name });
  });

  it('API key acotada a A no puede usarse con X-Company-Id de B', async () => {
    const admin = await as('admin@demo.pa');
    const k = await admin.post('/api/v1/admin/api-keys', { name: 'Solo A', permissions: ['products:read'] });
    const r = await api().get('/api/v1/products').set({ 'X-API-Key': k.body.secret, 'X-Company-Id': SEED.companyB });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('company_not_allowed');
  });

  it('JWT inválido → 401', async () => {
    const r = await api().get('/api/v1/products').set('Authorization', 'Bearer abc.def.ghi');
    expect(r.status).toBe(401);
  });

  it('montos fuera de rango → 400', async () => {
    const s = await as('admin@demo.pa');
    const r = await s.post('/api/v1/products', { sku: 'BIG-1', name: 'Enorme', unitPrice: 1e15 });
    expect(r.status).toBe(400);
  });
});
