import { env } from './env.js';

/** Credenciales del usuario final que el MCP reenvía a la API (BR-AI-001, BR-AI-005). */
export interface Credentials {
  authorization?: string;
  apiKey?: string;
  companyId?: string;
  /** Canal de auditoría: 'mcp' por defecto, 'ai' si lo pide el orquestador (con token interno). */
  channel?: 'mcp' | 'ai';
}

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(`API ${status}`);
  }
}

export function createApiClient(creds: Credentials, baseUrl = env.apiBaseUrl, fetchImpl: typeof fetch = fetch) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (creds.authorization) headers.authorization = creds.authorization;
  if (creds.apiKey) headers['x-api-key'] = creds.apiKey;
  if (creds.companyId) headers['x-company-id'] = creds.companyId;
  if (env.internalToken) {
    headers['x-cuadra-channel'] = creds.channel ?? 'mcp';
    headers['x-cuadra-internal'] = env.internalToken;
  }

  async function call<T = unknown>(method: string, path: string, body?: unknown, query?: Record<string, unknown>): Promise<T> {
    const qs = query
      ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString()
      : '';
    const res = await fetchImpl(`${baseUrl}/api/v1${path}${qs === '?' ? '' : qs}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`Respuesta no JSON de la API (${res.status})`);
    }
    if (!res.ok) throw new ApiError(res.status, data);
    return data as T;
  }

  return {
    get: <T = unknown>(path: string, query?: Record<string, unknown>) => call<T>('GET', path, undefined, query),
    post: <T = unknown>(path: string, body?: unknown) => call<T>('POST', path, body ?? {}),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
