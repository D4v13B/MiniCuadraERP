/** Catálogo de permisos (BR-RBAC-001). Forma: modulo:recurso:acción */
export const PERMISSIONS = [
  'third_parties:read',
  'third_parties:write',
  'products:read',
  'products:write',
  'inventory:read',
  'inventory:write',
  'sales:order:read',
  'sales:order:write',
  'sales:invoice:read',
  'sales:invoice:create',
  'accounting:read',
  'accounting:journal:write',
  'accounting:journal:post',
  'accounting:period:close',
  'reports:read',
  'reports:sales',
  'dashboard:read',
  'audit:read',
  'admin:api_keys',
  'admin:users',
  'ai:use',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ['admin', 'contador', 'vendedor', 'cajero', 'operador'] as const;
export type Role = (typeof ROLES)[number];

const COMMON: Permission[] = ['ai:use', 'dashboard:read'];

/** Matriz rol → permisos (SPEC-02, sección RBAC). */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: [...PERMISSIONS],
  contador: [
    ...COMMON,
    'third_parties:read',
    'products:read',
    'inventory:read',
    'sales:order:read',
    'sales:invoice:read',
    'accounting:read',
    'accounting:journal:write',
    'accounting:journal:post',
    'accounting:period:close',
    'reports:read',
    'reports:sales',
    'audit:read',
  ],
  vendedor: [
    ...COMMON,
    'third_parties:read',
    'third_parties:write',
    'products:read',
    'inventory:read',
    'sales:order:read',
    'sales:order:write',
    'sales:invoice:read',
    'sales:invoice:create',
    'reports:sales',
  ],
  cajero: [
    ...COMMON,
    'third_parties:read',
    'products:read',
    'inventory:read',
    'sales:order:read',
    'sales:order:write',
    'sales:invoice:read',
    'sales:invoice:create',
  ],
  operador: [...COMMON, 'products:read', 'products:write', 'inventory:read', 'inventory:write'],
};

export function permissionsForRole(role: string): Permission[] {
  return ROLE_PERMISSIONS[role as Role] ?? [];
}

export const MODULES = ['sales', 'inventory', 'accounting', 'pos', 'restaurant', 'projects', 'cooperative'] as const;
export type ModuleKey = (typeof MODULES)[number];
export const OPTIONAL_MODULES: ModuleKey[] = ['restaurant', 'projects', 'cooperative'];
