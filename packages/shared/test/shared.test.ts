import { describe, expect, it } from 'vitest';
import { allowedTools, isWriteTool, permissionsForRole, calcLine, weightedAverageCost, round2 } from '../src/index.js';

describe('RBAC y política de tools', () => {
  it('AC-AI-001 el operador no recibe invoice_sales_order', () => {
    const tools = allowedTools(permissionsForRole('operador'));
    expect(tools).not.toContain('invoice_sales_order');
    expect(tools).toContain('create_inventory_movement');
  });
  it('AC-AI-001 el vendedor no recibe reportes financieros', () => {
    const tools = allowedTools(permissionsForRole('vendedor'));
    expect(tools).not.toContain('get_trial_balance');
    expect(tools).toContain('invoice_sales_order');
  });
  it('admin tiene todas las tools', () => {
    expect(allowedTools(permissionsForRole('admin')).length).toBe(17);
  });
  it('clasifica tools de escritura (BR-AI-002)', () => {
    expect(isWriteTool('create_third_party')).toBe(true);
    expect(isWriteTool('get_stock')).toBe(false);
    expect(isWriteTool('drop_database')).toBe(false);
  });
  it('rol desconocido no tiene permisos', () => {
    expect(permissionsForRole('hacker')).toEqual([]);
  });
});

describe('cálculos monetarios', () => {
  it('BR-SALES-004 ITBMS 7% por línea redondeado', () => {
    expect(calcLine(2, 100, 0.07)).toEqual({ subtotal: 200, tax: 14 });
    expect(calcLine(3, 0.335, 0.07)).toEqual({ subtotal: 1.01, tax: 0.07 });
  });
  it('AC-INV-001 costo promedio ponderado', () => {
    expect(weightedAverageCost(10, 5, 10, 7)).toBe(6);
    expect(weightedAverageCost(0, 0, 5, 3.5)).toBe(3.5);
  });
  it('round2 redondea medio hacia arriba', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-1.005)).toBe(-1.01);
  });
});
