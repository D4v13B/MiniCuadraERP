import type { Permission } from './permissions.js';

/**
 * Política de tools compartida por cuadra-mcp y ai-orchestrator (SPEC-06).
 * readOnly=false ⇒ requiere confirmación humana (BR-AI-002).
 */
export const AI_TOOL_POLICY = {
  search_third_parties: { permission: 'third_parties:read', readOnly: true },
  search_products: { permission: 'products:read', readOnly: true },
  get_stock: { permission: 'inventory:read', readOnly: true },
  list_invoices: { permission: 'sales:invoice:read', readOnly: true },
  list_sales_orders: { permission: 'sales:order:read', readOnly: true },
  get_trial_balance: { permission: 'reports:read', readOnly: true },
  get_income_statement: { permission: 'reports:read', readOnly: true },
  get_receivables_aging: { permission: 'reports:read', readOnly: true },
  get_dashboard_kpis: { permission: 'dashboard:read', readOnly: true },
  // SPEC-08 / BR-FC-004: mismos permisos que sus endpoints
  get_sales_forecast: { permission: 'reports:sales', readOnly: true },
  get_stockout_forecast: { permission: 'inventory:read', readOnly: true },
  get_cashflow_forecast: { permission: 'reports:read', readOnly: true },
  create_third_party: { permission: 'third_parties:write', readOnly: false },
  create_sales_order: { permission: 'sales:order:write', readOnly: false },
  confirm_sales_order: { permission: 'sales:order:write', readOnly: false },
  invoice_sales_order: { permission: 'sales:invoice:create', readOnly: false },
  create_inventory_movement: { permission: 'inventory:write', readOnly: false },
} as const satisfies Record<string, { permission: Permission; readOnly: boolean }>;

export type AiToolName = keyof typeof AI_TOOL_POLICY;

/** Tools que un usuario puede usar según sus permisos efectivos (AC-AI-001). */
export function allowedTools(permissions: readonly string[]): AiToolName[] {
  const set = new Set(permissions);
  return (Object.keys(AI_TOOL_POLICY) as AiToolName[]).filter((t) => set.has(AI_TOOL_POLICY[t].permission));
}

export function isWriteTool(tool: string): boolean {
  return tool in AI_TOOL_POLICY && !AI_TOOL_POLICY[tool as AiToolName].readOnly;
}
