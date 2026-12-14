import type { AiToolName } from '@cuadra/shared';
import { INVALIDATES } from '../lib/queries';

export const TOOL_LABELS: Record<AiToolName, string> = {
  search_third_parties: 'terceros',
  search_products: 'productos',
  get_stock: 'existencias',
  list_invoices: 'facturas',
  list_sales_orders: 'pedidos',
  get_trial_balance: 'balance de prueba',
  get_income_statement: 'estado de resultados',
  get_receivables_aging: 'cartera por edades',
  get_dashboard_kpis: 'indicadores',
  get_sales_forecast: 'proyección de ventas',
  get_stockout_forecast: 'riesgo de quiebre de stock',
  get_cashflow_forecast: 'cobranza esperada',
  create_third_party: 'Crear tercero',
  create_sales_order: 'Crear pedido de venta',
  confirm_sales_order: 'Confirmar pedido',
  invoice_sales_order: 'Facturar pedido',
  create_inventory_movement: 'Registrar movimiento de inventario',
};

export function toolLabel(tool: string): string {
  return (TOOL_LABELS as Record<string, string>)[tool] ?? tool;
}

export const ARG_LABELS: Record<string, string> = {
  name: 'Nombre',
  kind: 'Tipo',
  taxId: 'RUC',
  email: 'Correo',
  phone: 'Teléfono',
  address: 'Dirección',
  paymentTermsDays: 'Días de crédito',
  customerId: 'Cliente',
  warehouseId: 'Bodega',
  productId: 'Producto',
  orderId: 'Pedido',
  id: 'ID',
  lines: 'Líneas',
  quantity: 'Cantidad',
  unitPrice: 'Precio unitario',
  unitCost: 'Costo unitario',
  type: 'Tipo',
  reference: 'Referencia',
  notes: 'Notas',
};

const VALUE_LABELS: Record<string, string> = {
  customer: 'Cliente',
  supplier: 'Proveedor',
  both: 'Cliente y proveedor',
  in: 'Entrada',
  out: 'Salida',
  adjust: 'Ajuste',
};

export function argLabel(k: string): string {
  return ARG_LABELS[k] ?? k;
}

export function argValue(k: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if ((k === 'kind' || k === 'type') && typeof v === 'string') return VALUE_LABELS[v] ?? v;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Rutas a refrescar cuando una acción propuesta se ejecuta. */
export function invalidationsForTool(tool: string): string[] {
  switch (tool) {
    case 'create_third_party':
      return [...INVALIDATES.thirdParties];
    case 'create_sales_order':
    case 'confirm_sales_order':
      return [...INVALIDATES.orders];
    case 'invoice_sales_order':
      return [...INVALIDATES.invoices];
    case 'create_inventory_movement':
      return [...INVALIDATES.inventory];
    default:
      return ['/dashboard'];
  }
}

/** Sugerencias iniciales según el rol en la empresa activa. */
export function suggestionsForRole(role: string): string[] {
  switch (role) {
    case 'admin':
      return ['¿Cuánto vendimos este mes?', 'Muéstrame el balance de prueba', '¿Cómo cierro un periodo contable?', 'Crea el cliente Ferretería Istmo'];
    case 'contador':
      return ['Muéstrame el balance de prueba', '¿Qué clientes tienen cartera vencida?', '¿Cómo registro un asiento manual?', '¿Cómo cierro un periodo contable?'];
    case 'vendedor':
      return ['¿Qué productos tienen stock bajo?', 'Crea el cliente Ferretería Istmo', '¿Cómo facturo un pedido?', 'Lista los pedidos confirmados'];
    case 'cajero':
      return ['¿Cómo facturo un pedido?', 'Lista las facturas recientes', '¿Cuánto stock hay de laptops?'];
    case 'operador':
      return ['¿Cuánto stock hay de laptops?', '¿Cómo registro una entrada de inventario?', '¿Qué productos tienen stock bajo?'];
    default:
      return ['¿Qué puedo hacer en CuadraERP?'];
  }
}
