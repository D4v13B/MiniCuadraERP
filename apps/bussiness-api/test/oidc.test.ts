import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '@cuadra/db';
import { api } from './helpers.js';

afterAll(closeDb);

describe('SSO OIDC (SEC-04)', () => {
  it('callback con state desconocido redirige al frontend con error y sin tokens', async () => {
    const r = await api().get('/api/v1/auth/oidc/callback?state=falso&code=x');
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.location);
    expect(loc.pathname).toBe('/auth/callback');
    const p = new URLSearchParams(loc.hash.slice(1));
    expect(p.get('error')).toBe('invalid_state');
    expect(p.get('accessToken')).toBeNull();
  });

  it('las rutas OIDC están documentadas como públicas en OpenAPI', async () => {
    const r = await api().get('/api/v1/openapi.json');
    expect(r.body.paths['/api/v1/auth/oidc/login'].get.description).toBe('Público');
  });
});
