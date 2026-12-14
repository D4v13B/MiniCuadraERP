/**
 * Cliente HTTP tipado para bussiness-api y ai-orchestrator.
 * - Adjunta Authorization (JWT) y X-Company-Id (empresa activa del selector).
 * - Ante un 401 intenta un único refresh (el refresh token rota: se guardan siempre los nuevos).
 * - Los errores problem+json se convierten en ApiError con `detail` legible.
 */

const ACCESS_KEY = 'cuadra.accessToken';
const REFRESH_KEY = 'cuadra.refreshToken';
const COMPANY_KEY = 'cuadra.companyId';

export const API_BASE = '/api/v1';
export const AI_BASE = '/api/ai';

export interface Problem {
  status: number;
  code: string;
  detail: string;
  errors?: unknown;
}

export class ApiError extends Error implements Problem {
  status: number;
  code: string;
  detail: string;
  errors?: unknown;
  constructor(p: Problem) {
    super(p.detail);
    this.name = 'ApiError';
    this.status = p.status;
    this.code = p.code;
    this.detail = p.detail;
    this.errors = p.errors;
  }
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

type Listener = () => void;
const sessionListeners = new Set<Listener>();

export const tokenStore = {
  get access(): string | null {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(t: Tokens) {
    localStorage.setItem(ACCESS_KEY, t.accessToken);
    localStorage.setItem(REFRESH_KEY, t.refreshToken);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export const companyStore = {
  get(): string | null {
    return localStorage.getItem(COMPANY_KEY);
  },
  set(id: string | null) {
    if (id) localStorage.setItem(COMPANY_KEY, id);
    else localStorage.removeItem(COMPANY_KEY);
  },
};

/** Notifica a la app cuando la sesión expira de forma irrecuperable. */
export function onSessionExpired(fn: Listener): () => void {
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

/** 'ok' = renovado · 'rejected' = la API rechazó el refresh (cerrar sesión) · 'unavailable' = red/5xx (conservar sesión). */
export type RefreshResult = 'ok' | 'rejected' | 'unavailable';
let refreshing: Promise<RefreshResult> | null = null;

/** Refresh único y compartido entre solicitudes concurrentes. */
export function refreshTokens(): Promise<RefreshResult> {
  if (refreshing) return refreshing;
  const rt = tokenStore.refresh;
  if (!rt) return Promise.resolve('rejected');
  refreshing = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (res.status === 400 || res.status === 401 || res.status === 403) return 'rejected';
      if (!res.ok) return 'unavailable';
      const t = (await res.json()) as Tokens;
      if (!t.accessToken || !t.refreshToken) return 'unavailable';
      tokenStore.set(t);
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<Problem> & { title?: string } = {};
  try {
    body = await res.json();
  } catch {
    /* cuerpo vacío o no JSON */
  }
  const fallback: Record<number, string> = {
    401: 'Su sesión expiró. Ingrese de nuevo.',
    403: 'No tiene permiso para esta acción.',
    404: 'Recurso no encontrado.',
    429: 'Se alcanzó el límite de solicitudes. Intente más tarde.',
  };
  return new ApiError({
    status: res.status,
    code: body.code ?? `http_${res.status}`,
    detail: body.detail ?? body.title ?? fallback[res.status] ?? `Error ${res.status} del servidor`,
    errors: body.errors,
  });
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Sin Authorization ni refresh (login, refresh). */
  anonymous?: boolean;
  headers?: Record<string, string>;
}

function buildHeaders(opts: RequestOptions): Headers {
  const h = new Headers(opts.headers);
  if (opts.body !== undefined) h.set('Content-Type', 'application/json');
  h.set('Accept', h.get('Accept') ?? 'application/json');
  if (!opts.anonymous) {
    const at = tokenStore.access;
    if (at) h.set('Authorization', `Bearer ${at}`);
    const company = companyStore.get();
    if (company) h.set('X-Company-Id', company);
  }
  return h;
}

/** fetch con auth + refresh único ante 401. Devuelve la Response cruda (útil para SSE). */
export async function rawFetch(url: string, opts: RequestOptions = {}): Promise<Response> {
  const doFetch = () =>
    fetch(url, {
      method: opts.method ?? 'GET',
      headers: buildHeaders(opts),
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  let res = await doFetch();
  if (res.status === 401 && !opts.anonymous && tokenStore.refresh) {
    const r = await refreshTokens();
    if (r === 'ok') res = await doFetch();
    else if (r === 'rejected') {
      // Solo un rechazo explícito del refresh cierra la sesión; una caída de red o un 5xx no
      tokenStore.clear();
      sessionListeners.forEach((fn) => fn());
    }
  }
  return res;
}

export async function request<T>(path: string, opts: RequestOptions = {}, base = API_BASE): Promise<T> {
  const res = await rawFetch(`${base}${path}`, opts);
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export const aiApi = {
  get: <T>(path: string) => request<T>(path, {}, AI_BASE),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }, AI_BASE),
};

/** Construye un query string omitiendo valores vacíos. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.detail;
  if (e instanceof Error) return e.message;
  return 'Error inesperado';
}
