/** IDs fijos del seed (útiles para pruebas y la demo). */
export const SEED = {
  tenant: '10000000-0000-4000-8000-000000000001',
  otherTenant: '10000000-0000-4000-8000-000000000002',
  companyA: '20000000-0000-4000-8000-00000000000a',
  companyB: '20000000-0000-4000-8000-00000000000b',
  companyOther: '20000000-0000-4000-8000-0000000000ff',
  branchA: '30000000-0000-4000-8000-00000000000a',
  branchB: '30000000-0000-4000-8000-00000000000b',
  warehouseA: '40000000-0000-4000-8000-00000000000a',
  warehouseB: '40000000-0000-4000-8000-00000000000b',
  password: 'Demo123!',
} as const;

export const SEED_USERS = [
  { email: 'admin@demo.pa', name: 'Ana Admin', roles: { A: 'admin', B: 'admin' } },
  { email: 'contador@demo.pa', name: 'Carlos Contador', roles: { A: 'contador', B: 'contador' } },
  { email: 'vendedor@demo.pa', name: 'Valeria Vendedora', roles: { A: 'vendedor' } },
  { email: 'cajero@demo.pa', name: 'Camilo Cajero', roles: { A: 'cajero' } },
  { email: 'operador@demo.pa', name: 'Olga Operadora', roles: { A: 'operador' } },
  { email: 'vendedor.b@demo.pa', name: 'Bruno Vendedor B', roles: { B: 'vendedor' } },
] as const;

/** Plan de cuentas unificado NIIF para PYMES (BR-ACC-005). */
export const CHART_OF_ACCOUNTS: Array<{ code: string; name: string; type: string; role?: string; postable?: boolean }> = [
  { code: '1', name: 'Activo', type: 'asset', postable: false },
  { code: '1.1', name: 'Activo corriente', type: 'asset', postable: false },
  { code: '1.1.01', name: 'Efectivo y equivalentes', type: 'asset', role: 'CASH' },
  { code: '1.1.03', name: 'Cuentas por cobrar clientes', type: 'asset', role: 'AR' },
  { code: '1.1.05', name: 'Inventario de mercancías', type: 'asset', role: 'INVENTORY' },
  { code: '1.2', name: 'Activo no corriente', type: 'asset', postable: false },
  { code: '1.2.01', name: 'Propiedad, planta y equipo', type: 'asset' },
  { code: '2', name: 'Pasivo', type: 'liability', postable: false },
  { code: '2.1', name: 'Pasivo corriente', type: 'liability', postable: false },
  { code: '2.1.01', name: 'Cuentas por pagar proveedores', type: 'liability', role: 'AP' },
  { code: '2.1.04', name: 'ITBMS por pagar', type: 'liability', role: 'TAX_PAYABLE' },
  { code: '3', name: 'Patrimonio', type: 'equity', postable: false },
  { code: '3.1.01', name: 'Capital social', type: 'equity', role: 'EQUITY' },
  { code: '3.2.01', name: 'Resultados acumulados', type: 'equity' },
  { code: '4', name: 'Ingresos', type: 'income', postable: false },
  { code: '4.1.01', name: 'Ingresos por ventas', type: 'income', role: 'REVENUE' },
  { code: '5', name: 'Costos y gastos', type: 'expense', postable: false },
  { code: '5.1.01', name: 'Costo de ventas', type: 'expense', role: 'COGS' },
  { code: '5.2.01', name: 'Gastos administrativos', type: 'expense' },
  { code: '5.2.05', name: 'Ajustes de inventario', type: 'expense', role: 'INV_ADJUST' },
];

export const SEED_PRODUCTS = [
  { sku: 'LAP-001', name: 'Laptop empresarial 14"', price: 850, cost: 600, qty: 20 },
  { sku: 'MON-024', name: 'Monitor 24" Full HD', price: 180, cost: 110, qty: 35 },
  { sku: 'TEC-101', name: 'Teclado inalámbrico', price: 35, cost: 18, qty: 80 },
  { sku: 'IMP-300', name: 'Impresora multifuncional', price: 320, cost: 210, qty: 8 },
  { sku: 'SRV-INS', name: 'Servicio de instalación (hora)', price: 45, cost: 0, qty: 0, service: true },
];

export const SEED_CUSTOMERS = [
  { name: 'Ferretería Istmo S.A.', taxId: '155-123-45', email: 'compras@ferreistmo.pa', terms: 30 },
  { name: 'Clínica San Fernando', taxId: '8-765-432', email: 'admin@clinicasf.pa', terms: 45 },
  { name: 'Colegio Bilingüe del Pacífico', taxId: '155-987-12', email: 'finanzas@cbp.edu.pa', terms: 30 },
  { name: 'Distribuidora Chiriquí', taxId: '4-222-1111', email: 'pagos@dchiriqui.pa', terms: 15 },
];
