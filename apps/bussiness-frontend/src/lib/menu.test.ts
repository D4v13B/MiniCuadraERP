import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '@cuadra/shared';
import { FORECAST_PERMISSIONS, MENU, filterMenu, hasPermission } from './menu';

const ALL_MODULES = ['sales', 'inventory', 'accounting'];
const keys = (sections: ReturnType<typeof filterMenu>) => sections.flatMap((s) => s.items.map((i) => i.key));

describe('filterMenu', () => {
  it('admin ve todo el menú', () => {
    const out = filterMenu([...PERMISSIONS], ALL_MODULES);
    expect(keys(out)).toEqual(MENU.flatMap((s) => s.items.map((i) => i.key)));
  });

  it('sin permisos no hay menú (las secciones vacías se eliminan)', () => {
    expect(filterMenu([], ALL_MODULES)).toEqual([]);
  });

  it('vendedor: ventas y maestros, sin contabilidad ni administración', () => {
    const k = keys(filterMenu(ROLE_PERMISSIONS.vendedor, ALL_MODULES));
    expect(k).toEqual(expect.arrayContaining(['dashboard', 'third-parties', 'products', 'orders', 'new-order', 'invoices', 'sales-summary', 'stock']));
    expect(k).not.toContain('movement'); // no tiene inventory:write
    expect(k).not.toContain('accounts');
    expect(k).not.toContain('manual-entry');
    expect(k).not.toContain('trial-balance');
    expect(k).not.toContain('api-keys');
    expect(k).not.toContain('audit');
  });

  it('contador: contabilidad, reportes y auditoría, sin escribir ventas ni API keys', () => {
    const out = filterMenu(ROLE_PERMISSIONS.contador, ALL_MODULES);
    const k = keys(out);
    expect(k).toEqual(expect.arrayContaining(['accounts', 'journal', 'manual-entry', 'periods', 'trial-balance', 'balance-sheet', 'aging', 'audit']));
    expect(k).not.toContain('new-order');
    expect(k).not.toContain('api-keys');
    expect(out.find((s) => s.key === 'admin')?.items.map((i) => i.key)).toEqual(['audit']);
  });

  it('operador: solo tablero, productos e inventario (con registro de movimientos)', () => {
    expect(keys(filterMenu(ROLE_PERMISSIONS.operador, ALL_MODULES))).toEqual(['dashboard', 'products', 'stock', 'kardex', 'movement', 'valuation', 'forecast']);
  });

  it('cada opción mostrada exige un permiso que el rol tiene', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      for (const s of filterMenu(perms, ALL_MODULES))
        for (const i of s.items) if (!i.comingSoon) expect(hasPermission(perms, i.permission) && hasPermission(perms, i.anyPermission), `${role} → ${i.key}`).toBe(true);
    }
  });

  it('oculta opciones de módulos que no están en el plan', () => {
    const k = keys(filterMenu([...PERMISSIONS], ['sales']));
    expect(k).toContain('orders');
    expect(k).not.toContain('stock');
    expect(k).not.toContain('journal');
    // Reportes y maestros no dependen de un módulo del plan
    expect(k).toContain('trial-balance');
    expect(k).toContain('products');
  });

  it('agrega "Próximamente" solo para los módulos opcionales contratados', () => {
    const out = filterMenu(ROLE_PERMISSIONS.cajero, [...ALL_MODULES, 'projects', 'cooperative', 'pos']);
    const soon = out.find((s) => s.key === 'coming-soon');
    expect(soon?.label).toBe('Próximamente');
    expect(soon?.items.map((i) => i.label)).toEqual(['Proyectos', 'Cooperativa']);
    expect(soon?.items.every((i) => i.comingSoon && i.to.startsWith('/modulos/'))).toBe(true);
    expect(filterMenu(ROLE_PERMISSIONS.cajero, ALL_MODULES).some((s) => s.key === 'coming-soon')).toBe(false);
  });
});

describe('hasPermission', () => {
  it('sin permiso requerido siempre es visible', () => {
    expect(hasPermission([], undefined)).toBe(true);
  });
  it('con lista ausente no concede nada', () => {
    expect(hasPermission(undefined, 'ai:use')).toBe(false);
  });
  it('con varios permisos basta con tener uno (Predicciones)', () => {
    expect(hasPermission(['inventory:read'], FORECAST_PERMISSIONS)).toBe(true);
    expect(hasPermission(['ai:use', 'dashboard:read'], FORECAST_PERMISSIONS)).toBe(false);
  });
});
