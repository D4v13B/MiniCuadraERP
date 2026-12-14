import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router';
import {
  ArrowLeftRight,
  BookOpen,
  Boxes,
  Building2,
  CalendarRange,
  ChartColumn,
  Clock,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  NotebookTabs,
  Package,
  PenLine,
  PieChart,
  Receipt,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  SquarePlus,
  TrendingUp,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { filterMenu, hasPermission, type IconName } from '../lib/menu';
import { Button, ErrorState, LoadingState, cx } from './ui';
import { Logo } from './Logo';
import { AssistantPanel } from '../assistant/AssistantPanel';

const ICONS: Record<IconName, LucideIcon> = {
  dashboard: LayoutDashboard,
  users: Users,
  package: Package,
  boxes: Boxes,
  history: History,
  arrows: ArrowLeftRight,
  scale: Scale,
  cart: ShoppingCart,
  cartPlus: SquarePlus,
  receipt: Receipt,
  book: BookOpen,
  notebook: NotebookTabs,
  penLine: PenLine,
  calendar: CalendarRange,
  chart: ChartColumn,
  trending: TrendingUp,
  pie: PieChart,
  clock: Clock,
  key: KeyRound,
  shield: ShieldCheck,
  sparkles: Sparkles,
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  contador: 'Contador',
  vendedor: 'Vendedor',
  cajero: 'Cajero',
  operador: 'Operador',
};
export const roleLabel = (r: string) => ROLE_LABELS[r] ?? r;

/** Requiere sesión; mientras carga /auth/me muestra un indicador. */
export function RequireAuth() {
  const { status, error, retry, logout } = useAuth();
  const location = useLocation();
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (status === 'loading') return <LoadingState label="Cargando su sesión…" />;
  if (status === 'error')
    return (
      <div className="mx-auto max-w-md pt-24">
        <ErrorState error={error} onRetry={retry} />
        <div className="text-center">
          <Button variant="ghost" onClick={() => void logout()}>
            Volver al inicio de sesión
          </Button>
        </div>
      </div>
    );
  return <AppLayout />;
}

/**
 * Oculta una pantalla si el usuario no tiene el permiso (solo reflejo en UI; la API
 * vuelve a validar y respondería 403).
 */
/** `permission` puede ser una lista: basta con tener uno de ellos. */
export function RequirePermission({ permission, children }: { permission: string | readonly string[]; children: ReactNode }) {
  const { me } = useAuth();
  if (!hasPermission(me?.permissions, permission))
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-amber-200 bg-amber-50 p-6 text-center">
        <h1 className="text-base font-semibold text-amber-900">Sin acceso</h1>
        <p className="mt-1 text-sm text-amber-800">Su rol no tiene el permiso necesario para esta pantalla.</p>
      </div>
    );
  return <>{children}</>;
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { me } = useAuth();
  const sections = useMemo(() => filterMenu(me?.permissions ?? [], me?.modules ?? []), [me]);
  return (
    <nav aria-label="Menú principal" className="flex-1 overflow-y-auto px-2 py-3">
      {sections.map((s) => (
        <div key={s.key} className="mb-3">
          <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{s.label}</p>
          <ul>
            {s.items.map((i) => {
              const Icon = ICONS[i.icon];
              return (
                <li key={i.key}>
                  <NavLink
                    to={i.to}
                    end={i.to === '/' || i.to === '/inventario' || i.to === '/ventas/pedidos'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cx(
                        'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors',
                        isActive ? 'bg-brand-600/20 font-medium text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
                      )
                    }
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="truncate">{i.label}</span>
                    {i.comingSoon && <span className="ml-auto rounded bg-white/10 px-1.5 py-px text-[10px] text-slate-300">Pronto</span>}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function CompanySelector() {
  const { me, switchCompany } = useAuth();
  const id = useId();
  if (!me || me.companies.length < 2) {
    return me ? (
      <span className="hidden items-center gap-1.5 text-sm text-slate-600 sm:inline-flex">
        <Building2 className="size-4 text-slate-400" aria-hidden />
        {me.companies[0]?.name}
      </span>
    ) : null;
  }
  return (
    <div className="flex items-center gap-1.5">
      <Building2 className="size-4 text-slate-400" aria-hidden />
      <label htmlFor={id} className="sr-only">
        Empresa activa
      </label>
      <select id={id} className="input-erp max-w-[14rem] py-1" value={me.activeCompanyId} onChange={(e) => switchCompany(e.target.value)}>
        {me.companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function AppLayout() {
  const { me, logout, can } = useAuth();
  const [mobileNav, setMobileNav] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMobileNav(false), [location.pathname]);

  return (
    <div className="flex h-screen overflow-hidden">
      <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Saltar al contenido
      </a>
      {/* Sidebar */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-slate-900 transition-transform lg:static lg:translate-x-0',
          mobileNav ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-12 items-center justify-between border-b border-white/10 px-4">
          <Logo inverted />
          <button type="button" className="rounded p-1 text-slate-300 hover:text-white lg:hidden" onClick={() => setMobileNav(false)} aria-label="Cerrar menú">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <Sidebar onNavigate={() => setMobileNav(false)} />
      </aside>
      {mobileNav && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setMobileNav(false)} aria-hidden />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-4">
          <button type="button" className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileNav(true)} aria-label="Abrir menú">
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <CompanySelector />
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {can('ai:use') && (
              <Button
                variant={assistantOpen ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setAssistantOpen((o) => !o)}
                aria-expanded={assistantOpen}
                aria-controls="assistant-panel"
                icon={<Sparkles className="size-4" aria-hidden />}
              >
                <span className="hidden sm:inline">Asistente</span>
              </Button>
            )}
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-medium text-slate-800">{me?.user.name}</p>
              <p className="text-xs text-slate-500">{roleLabel(me?.role ?? '')}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void logout()} icon={<LogOut className="size-4" aria-hidden />} aria-label="Cerrar sesión" title="Cerrar sesión">
              <span className="hidden md:inline">Salir</span>
            </Button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main id="main" className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-5" tabIndex={-1}>
            <Outlet />
          </main>
          {assistantOpen && can('ai:use') && <AssistantPanel onClose={() => setAssistantOpen(false)} />}
        </div>
      </div>
    </div>
  );
}
