import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../lib/api';
import { Spinner } from '../components/ui';

export type CallbackResult = { kind: 'tokens'; accessToken: string; refreshToken: string } | { kind: 'error'; code: string; detail: string };

const SSO_ERRORS: Record<string, string> = {
  access_denied: 'El proveedor de identidad rechazó el acceso.',
  user_not_found: 'Su usuario no está registrado en CuadraERP.',
  invalid_state: 'La sesión de inicio de SSO expiró. Intente de nuevo.',
};

/** Interpreta el fragmento `#accessToken=…&refreshToken=…` o `#error=…&detail=…` del callback OIDC. */
export function parseCallbackHash(hash: string): CallbackResult {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const error = p.get('error');
  if (error) return { kind: 'error', code: error, detail: p.get('detail') || SSO_ERRORS[error] || `No fue posible ingresar con SSO (${error}).` };
  const accessToken = p.get('accessToken');
  const refreshToken = p.get('refreshToken');
  if (!accessToken || !refreshToken) return { kind: 'error', code: 'missing_tokens', detail: 'La respuesta del SSO no incluyó credenciales.' };
  return { kind: 'tokens', accessToken, refreshToken };
}

/** /auth/callback — destino del SSO OIDC. */
export function AuthCallbackPage() {
  const { acceptTokens } = useAuth();
  const navigate = useNavigate();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return; // StrictMode monta dos veces: el hash solo se procesa una vez.
    handled.current = true;
    const result = parseCallbackHash(window.location.hash);
    // Quita los tokens de la barra de direcciones y del historial.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (result.kind === 'error') {
      navigate('/login', { replace: true, state: { ssoError: result.detail } });
      return;
    }
    acceptTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken })
      .then(() => navigate('/', { replace: true }))
      .catch((e) => navigate('/login', { replace: true, state: { ssoError: errorMessage(e) } }));
  }, [acceptTokens, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner label="Completando el inicio de sesión…" />
    </div>
  );
}
