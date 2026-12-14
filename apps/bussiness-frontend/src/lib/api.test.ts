import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, onSessionExpired, tokenStore } from './api';

const json = (body: unknown, status = 200, type = 'application/json') => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } });

describe('cliente API', () => {
  beforeEach(() => {
    tokenStore.set({ accessToken: 'old-access', refreshToken: 'old-refresh-token-xxxxxxxx' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('convierte problem+json en ApiError con detail', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ status: 409, code: 'insufficient_stock', detail: 'Stock insuficiente para LAP-001' }, 409, 'application/problem+json'));
    const err = await api.post('/sales/orders/x/invoice').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'insufficient_stock', detail: 'Stock insuficiente para LAP-001' });
  });

  it('ante un 401 hace un refresh, guarda los tokens rotados y reintenta una vez', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth/refresh')) {
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: 'old-refresh-token-xxxxxxxx' });
        return json({ accessToken: 'new-access', refreshToken: 'new-refresh-token-yyyyyyyy' });
      }
      const auth = new Headers(init?.headers).get('Authorization');
      return auth === 'Bearer new-access' ? json({ ok: true }) : json({ status: 401, code: 'unauthorized', detail: 'Token expirado' }, 401);
    });
    await expect(api.get('/auth/me')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(tokenStore.access).toBe('new-access');
    expect(tokenStore.refresh).toBe('new-refresh-token-yyyyyyyy');
  });

  it('solicitudes concurrentes con 401 comparten un único refresh', async () => {
    let refreshes = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth/refresh')) {
        refreshes++;
        return json({ accessToken: 'new-access', refreshToken: 'new-refresh-token-yyyyyyyy' });
      }
      return new Headers(init?.headers).get('Authorization') === 'Bearer new-access' ? json({ ok: 1 }) : json({}, 401);
    });
    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(refreshes).toBe(1);
  });

  it('si el refresh falla, limpia la sesión y notifica', async () => {
    const expired = vi.fn();
    const off = onSessionExpired(expired);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (String(url).endsWith('/auth/refresh') ? json({ status: 401 }, 401) : json({ status: 401, code: 'unauthorized', detail: 'Token expirado' }, 401)));
    await expect(api.get('/products')).rejects.toMatchObject({ status: 401 });
    expect(tokenStore.access).toBeNull();
    expect(expired).toHaveBeenCalledOnce();
    off();
  });
});

describe('refresh ante fallas de red (revisión PR #20, H2)', () => {
  it('un 5xx del refresh no borra la sesión; un 401 sí', async () => {
    const { tokenStore, rawFetch } = await import('./api');
    tokenStore.set({ accessToken: 'a', refreshToken: 'r' } as never);
    const responses = [new Response('', { status: 401 }), new Response('', { status: 503 })];
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => responses.shift()!) as typeof fetch;
    await rawFetch('/api/v1/products');
    expect(tokenStore.refresh).toBe('r');
    responses.push(new Response('', { status: 401 }), new Response('', { status: 401 }));
    await rawFetch('/api/v1/products');
    expect(tokenStore.refresh).toBeFalsy();
    globalThis.fetch = orig;
  });
});
