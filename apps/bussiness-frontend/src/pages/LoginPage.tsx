import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { KeyRound, LogIn } from 'lucide-react';
import { LoginInput } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { API_BASE } from '../lib/api';
import { Button, InlineError, TextInput } from '../components/ui';
import { Logo } from '../components/Logo';

export const OIDC_LOGIN_URL = `${API_BASE}/auth/oidc/login`;

export interface LoginLocationState {
  from?: string;
  ssoError?: string;
}

export function LoginPage() {
  const { login, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState<unknown>(state.ssoError ? new Error(state.ssoError) : null);
  const [busy, setBusy] = useState(false);

  if (status === 'authenticated') return <Navigate to={state.from ?? '/'} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = LoginInput.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      const f = parsed.error.flatten().fieldErrors;
      setFieldErrors({ email: f.email ? 'Ingrese un correo válido' : undefined, password: f.password ? 'Ingrese su contraseña' : undefined });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await login(parsed.data.email, parsed.data.password);
      navigate(state.from ?? '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 to-brand-50 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Logo large />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Ingresar</h1>
          <p className="mb-4 text-sm text-slate-500">Use su cuenta corporativa para acceder al ERP.</p>
          <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
            <TextInput label="Correo electrónico" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} required />
            <TextInput label="Contraseña" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} required />
            <InlineError error={error} />
            <Button type="submit" variant="primary" loading={busy} icon={<LogIn className="size-4" aria-hidden />} className="mt-1 w-full">
              Ingresar
            </Button>
          </form>
          <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />o<span className="h-px flex-1 bg-slate-200" />
          </div>
          {/* Redirect completo del navegador (no fetch): el IdP necesita la navegación. */}
          <a
            href={OIDC_LOGIN_URL}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <KeyRound className="size-4" aria-hidden />
            Ingresar con SSO (OIDC)
          </a>
        </div>
        <p className="mt-4 text-center text-xs text-slate-500">MiniCuadraERP · Panamá · ITBMS</p>
      </div>
    </div>
  );
}
