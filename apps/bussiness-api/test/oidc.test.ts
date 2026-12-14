import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '@cuadra/db';
import { api } from './helpers.js';
import { resolveSsoUser, __test } from '../src/modules/oidc.js';

afterAll(closeDb);

const errorOf = (location: string) => new URLSearchParams(new URL(location).hash.slice(1)).get('error');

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

  it('state válido pero de otro navegador (sin cookie o cookie distinta) → invalid_state (anti login-CSRF)', async () => {
    __test.pending.set('st-1', { verifier: 'v', nonce: 'n', exp: Date.now() + 60_000, browser: 'b-correcto' });
    const sinCookie = await api().get('/api/v1/auth/oidc/callback?state=st-1&code=x');
    expect(errorOf(sinCookie.headers.location)).toBe('invalid_state');
    __test.pending.set('st-2', { verifier: 'v', nonce: 'n', exp: Date.now() + 60_000, browser: 'b-correcto' });
    const otra = await api().get('/api/v1/auth/oidc/callback?state=st-2&code=x').set('Cookie', `${__test.COOKIE}=b-atacante`);
    expect(errorOf(otra.headers.location)).toBe('invalid_state');
  });

  it('state reutilizado o expirado → invalid_state', async () => {
    __test.pending.set('st-exp', { verifier: 'v', nonce: 'n', exp: Date.now() - 1, browser: 'b' });
    const exp = await api().get('/api/v1/auth/oidc/callback?state=st-exp&code=x').set('Cookie', `${__test.COOKIE}=b`);
    expect(errorOf(exp.headers.location)).toBe('invalid_state');
    const again = await api().get('/api/v1/auth/oidc/callback?state=st-exp&code=x').set('Cookie', `${__test.COOKIE}=b`);
    expect(errorOf(again.headers.location)).toBe('invalid_state');
  });

  it('vinculación: email no verificado, inexistente, mayúsculas', async () => {
    expect(await resolveSsoUser({ email: 'admin@demo.pa', email_verified: false })).toMatchObject({ error: 'email_not_verified' });
    expect(await resolveSsoUser({ email: 'admin@demo.pa' })).toMatchObject({ error: 'email_not_verified' });
    expect(await resolveSsoUser({ email: 'nadie@otra.com', email_verified: true })).toMatchObject({ error: 'user_not_provisioned' });
    expect(await resolveSsoUser({ email: '  Contador@Demo.PA ', email_verified: true })).toMatchObject({ email: 'contador@demo.pa' });
  });

  it('las rutas OIDC están documentadas como públicas en OpenAPI', async () => {
    const r = await api().get('/api/v1/openapi.json');
    expect(r.body.paths['/api/v1/auth/oidc/login'].get.description).toBe('Público');
  });
});
