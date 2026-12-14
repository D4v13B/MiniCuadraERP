import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, companyStore, onSessionExpired, request, tokenStore, type Tokens } from '../lib/api';
import { hasPermission } from '../lib/menu';
import type { LoginResponse, Me } from '../lib/types';

type Status = 'loading' | 'anonymous' | 'authenticated' | 'error';

interface AuthState {
  status: Status;
  me: Me | null;
  error: unknown;
  companyId: string | null;
  login: (email: string, password: string) => Promise<void>;
  /** Guarda tokens obtenidos por otra vía (SSO OIDC) y carga el contexto. */
  acceptTokens: (t: Tokens) => Promise<void>;
  logout: () => Promise<void>;
  switchCompany: (id: string) => void;
  can: (permission: string) => boolean;
  retry: () => void;
}

const Ctx = createContext<AuthState | null>(null);
export const ME_KEY = ['auth', 'me'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [hasToken, setHasToken] = useState(() => !!tokenStore.access || !!tokenStore.refresh);
  const [companyId, setCompanyId] = useState<string | null>(() => companyStore.get());

  const meQuery = useQuery({
    queryKey: ME_KEY,
    enabled: hasToken,
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me');
      } catch (e) {
        // La empresa guardada ya no es accesible: se vuelve a la predeterminada.
        if (e instanceof ApiError && e.code === 'company_not_allowed') {
          companyStore.set(null);
          setCompanyId(null);
          return api.get<Me>('/auth/me');
        }
        throw e;
      }
    },
  });

  // Sincroniza la empresa activa con la que resolvió la API.
  useEffect(() => {
    const me = meQuery.data;
    if (me && me.activeCompanyId !== companyStore.get()) {
      companyStore.set(me.activeCompanyId);
      setCompanyId(me.activeCompanyId);
    }
  }, [meQuery.data]);

  useEffect(
    () =>
      onSessionExpired(() => {
        setHasToken(false);
        qc.clear();
      }),
    [qc],
  );

  // 401 definitivo en /auth/me → sesión inválida.
  useEffect(() => {
    if (meQuery.error instanceof ApiError && meQuery.error.status === 401) {
      tokenStore.clear();
      setHasToken(false);
    }
  }, [meQuery.error]);

  const acceptTokens = useCallback(
    async (t: Tokens) => {
      tokenStore.set(t);
      qc.clear();
      setHasToken(true);
      await qc.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.get<Me>('/auth/me') });
    },
    [qc],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await request<LoginResponse>('/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
      await acceptTokens(res);
    },
    [acceptTokens],
  );

  const logout = useCallback(async () => {
    const rt = tokenStore.refresh;
    if (rt) await request('/auth/logout', { method: 'POST', body: { refreshToken: rt }, anonymous: true }).catch(() => undefined);
    tokenStore.clear();
    setHasToken(false);
    qc.clear();
  }, [qc]);

  const switchCompany = useCallback(
    (id: string) => {
      if (id === companyStore.get()) return;
      companyStore.set(id);
      setCompanyId(id);
      // Todos los datos cacheados pertenecen a la empresa anterior.
      qc.clear();
      void qc.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.get<Me>('/auth/me') });
    },
    [qc],
  );

  const me = hasToken ? (meQuery.data ?? null) : null;
  const status: Status = !hasToken ? 'anonymous' : meQuery.data ? 'authenticated' : meQuery.isError ? 'error' : 'loading';

  const value = useMemo<AuthState>(
    () => ({
      status,
      me,
      error: meQuery.error,
      companyId,
      login,
      acceptTokens,
      logout,
      switchCompany,
      can: (p) => hasPermission(me?.permissions, p),
      retry: () => void meQuery.refetch(),
    }),
    [status, me, meQuery, companyId, login, acceptTokens, logout, switchCompany],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fuera de AuthProvider');
  return c;
}
