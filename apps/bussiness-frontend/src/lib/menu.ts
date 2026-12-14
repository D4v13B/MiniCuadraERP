import type { ModuleKey, Permission } from '@cuadra/shared';
import { OPTIONAL_MODULES } from '@cuadra/shared';

/**
 * Menú lateral. El filtrado por permisos solo oculta opciones: la API es quien
 * autoriza cada solicitud (ocultar no es seguridad).
 */
export interface MenuItem {
  key: string;
  label: string;
  to: string;
  /** Permiso requerido para mostrar la opción. */
  permission?: Permission;
  /** Alternativa a `permission`: basta con tener uno de estos permisos. */
  anyPermission?: readonly Permission[];
  /** Módulo del plan requerido (sales, inventory, accounting…). */
  module?: ModuleKey;
  icon: IconName;
  comingSoon?: boolean;
}

export interface MenuSection {
  key: string;
  label: string;
  items: MenuItem[];
}

export type IconName =
  | 'dashboard'
  | 'users'
  | 'package'
  | 'boxes'
  | 'history'
  | 'arrows'
  | 'scale'
  | 'cart'
  | 'cartPlus'
  | 'receipt'
  | 'book'
  | 'notebook'
  | 'penLine'
  | 'calendar'
  | 'chart'
  | 'trending'
  | 'pie'
  | 'clock'
  | 'key'
  | 'shield'
  | 'sparkles';

/**
 * Predicciones (SPEC-08, BR-FC-004): cada pestaña tiene su permiso (ventas `reports:sales`,
 * quiebre `inventory:read`, cobranza `reports:read`). La página se muestra con cualquiera de ellos.
 */
export const FORECAST_PERMISSIONS = ['reports:sales', 'inventory:read', 'reports:read'] as const satisfies readonly Permission[];

export const MENU: MenuSection[] = [
  {
    key: 'general',
    label: 'General',
    items: [{ key: 'dashboard', label: 'Tablero', to: '/', permission: 'dashboard:read', icon: 'dashboard' }],
  },
  {
    key: 'masters',
    label: 'Maestros',
    items: [
      { key: 'third-parties', label: 'Terceros', to: '/terceros', permission: 'third_parties:read', icon: 'users' },
      { key: 'products', label: 'Productos', to: '/productos', permission: 'products:read', icon: 'package' },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventario',
    items: [
      { key: 'stock', label: 'Existencias', to: '/inventario', permission: 'inventory:read', module: 'inventory', icon: 'boxes' },
      { key: 'kardex', label: 'Kardex', to: '/inventario/kardex', permission: 'inventory:read', module: 'inventory', icon: 'history' },
      { key: 'movement', label: 'Registrar movimiento', to: '/inventario/movimiento', permission: 'inventory:write', module: 'inventory', icon: 'arrows' },
      { key: 'valuation', label: 'Valorización', to: '/inventario/valorizacion', permission: 'inventory:read', module: 'inventory', icon: 'scale' },
    ],
  },
  {
    key: 'sales',
    label: 'Ventas',
    items: [
      { key: 'orders', label: 'Pedidos', to: '/ventas/pedidos', permission: 'sales:order:read', module: 'sales', icon: 'cart' },
      { key: 'new-order', label: 'Nuevo pedido', to: '/ventas/pedidos/nuevo', permission: 'sales:order:write', module: 'sales', icon: 'cartPlus' },
      { key: 'invoices', label: 'Facturas', to: '/ventas/facturas', permission: 'sales:invoice:read', module: 'sales', icon: 'receipt' },
    ],
  },
  {
    key: 'accounting',
    label: 'Contabilidad',
    items: [
      { key: 'accounts', label: 'Plan de cuentas', to: '/contabilidad/cuentas', permission: 'accounting:read', module: 'accounting', icon: 'book' },
      { key: 'journal', label: 'Libro diario', to: '/contabilidad/diario', permission: 'accounting:read', module: 'accounting', icon: 'notebook' },
      { key: 'manual-entry', label: 'Asiento manual', to: '/contabilidad/asientos/nuevo', permission: 'accounting:journal:write', module: 'accounting', icon: 'penLine' },
      { key: 'periods', label: 'Periodos', to: '/contabilidad/periodos', permission: 'accounting:read', module: 'accounting', icon: 'calendar' },
    ],
  },
  {
    key: 'reports',
    label: 'Reportes',
    items: [
      { key: 'trial-balance', label: 'Balance de prueba', to: '/reportes/balance-prueba', permission: 'reports:read', icon: 'scale' },
      { key: 'income-statement', label: 'Estado de resultados', to: '/reportes/estado-resultados', permission: 'reports:read', icon: 'trending' },
      { key: 'balance-sheet', label: 'Estado de situación', to: '/reportes/estado-situacion', permission: 'reports:read', icon: 'pie' },
      { key: 'aging', label: 'Cartera por edades', to: '/reportes/cartera', permission: 'reports:read', icon: 'clock' },
      { key: 'sales-summary', label: 'Resumen de ventas', to: '/reportes/ventas', permission: 'reports:sales', icon: 'chart' },
      { key: 'forecast', label: 'Predicciones', to: '/reportes/predicciones', anyPermission: FORECAST_PERMISSIONS, icon: 'trending' },
    ],
  },
  {
    key: 'admin',
    label: 'Administración',
    items: [
      { key: 'api-keys', label: 'API keys', to: '/admin/api-keys', permission: 'admin:api_keys', icon: 'key' },
      { key: 'audit', label: 'Bitácora de auditoría', to: '/admin/auditoria', permission: 'audit:read', icon: 'shield' },
    ],
  },
];

export const OPTIONAL_MODULE_LABELS: Record<string, string> = {
  projects: 'Proyectos',
  restaurant: 'Restaurante',
  cooperative: 'Cooperativa',
};

export function hasPermission(permissions: readonly string[] | undefined, p: string | readonly string[] | undefined): boolean {
  if (!p) return true;
  if (typeof p !== 'string') return p.some((x) => !!permissions?.includes(x));
  return !!permissions?.includes(p);
}

/**
 * Filtra el menú por permisos efectivos y módulos del plan. Las secciones vacías
 * se eliminan. Los módulos opcionales contratados aparecen como "Próximamente".
 */
export function filterMenu(permissions: readonly string[], modules: readonly string[], menu: MenuSection[] = MENU): MenuSection[] {
  const out = menu
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => hasPermission(permissions, i.permission) && hasPermission(permissions, i.anyPermission) && (!i.module || modules.includes(i.module))),
    }))
    .filter((s) => s.items.length > 0);

  const optional = OPTIONAL_MODULES.filter((m) => modules.includes(m));
  if (optional.length) {
    out.push({
      key: 'coming-soon',
      label: 'Próximamente',
      items: optional.map((m) => ({
        key: `module-${m}`,
        label: OPTIONAL_MODULE_LABELS[m] ?? m,
        to: `/modulos/${m}`,
        icon: 'sparkles' as const,
        comingSoon: true,
      })),
    });
  }
  return out;
}
