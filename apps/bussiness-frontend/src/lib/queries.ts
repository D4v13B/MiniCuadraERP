import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';
import { useAuth } from '../auth/AuthContext';

/**
 * Query GET tipada contra /api/v1. La clave incluye la empresa activa
 * (X-Company-Id) para que los datos nunca se mezclen entre empresas.
 */
export function useApiQuery<T>(path: string | null, opts: { enabled?: boolean; keepPrevious?: boolean } = {}) {
  const { companyId } = useAuth();
  return useQuery({
    queryKey: ['api', companyId, path],
    queryFn: ({ signal }) => api.get<T>(path!, signal),
    enabled: !!path && opts.enabled !== false,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });
}

/** Invalida todas las queries cuya ruta empieza por alguno de los prefijos. */
export function invalidatePaths(qc: QueryClient, prefixes: string[]) {
  return qc.invalidateQueries({
    predicate: (q) => {
      const path = q.queryKey[0] === 'api' ? q.queryKey[2] : undefined;
      return typeof path === 'string' && prefixes.some((p) => path.startsWith(p));
    },
  });
}

/** Mutación que invalida rutas relacionadas al terminar con éxito. */
export function useApiMutation<TVars, TRes>(fn: (v: TVars) => Promise<TRes>, invalidate: string[], onSuccess?: (r: TRes, v: TVars) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, v) => {
      await invalidatePaths(qc, invalidate);
      onSuccess?.(r, v);
    },
  });
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Rutas a invalidar tras cada tipo de escritura (también usado por el asistente IA). */
export const INVALIDATES = {
  thirdParties: ['/third-parties', '/dashboard', '/reports/receivables-aging'],
  products: ['/products', '/inventory', '/reports/inventory-valuation', '/reports/forecast/stockout', '/dashboard'],
  inventory: ['/inventory', '/products', '/reports', '/dashboard', '/accounting'],
  orders: ['/sales/orders', '/dashboard'],
  invoices: ['/sales/orders', '/invoices', '/inventory', '/products', '/accounting', '/reports', '/dashboard', '/third-parties'],
  accounting: ['/accounting', '/reports', '/dashboard'],
  apiKeys: ['/admin/api-keys', '/audit-log'],
} as const;
