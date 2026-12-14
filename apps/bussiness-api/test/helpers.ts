import request from 'supertest';
import { createApp } from '../src/app.js';
import { SEED } from '@cuadra/db';

export const app = createApp();
export const api = () => request(app);

const cache = new Map<string, string>();
export async function login(email: string): Promise<string> {
  if (cache.has(email)) return cache.get(email)!;
  const r = await api().post('/api/v1/auth/login').send({ email, password: SEED.password });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  cache.set(email, r.body.accessToken);
  return r.body.accessToken;
}

export const as = async (email: string, companyId: string = SEED.companyA) => {
  const token = await login(email);
  const h = { Authorization: `Bearer ${token}`, 'X-Company-Id': companyId };
  return {
    get: (u: string) => api().get(u).set(h),
    post: (u: string, body?: object) => api().post(u).set(h).send(body ?? {}),
    patch: (u: string, body?: object) => api().patch(u).set(h).send(body ?? {}),
    delete: (u: string) => api().delete(u).set(h),
    headers: h,
  };
};

export { SEED };
