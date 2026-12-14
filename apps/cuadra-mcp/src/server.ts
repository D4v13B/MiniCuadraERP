import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AI_TOOL_POLICY, type AiToolName } from '@cuadra/shared';
import { ApiError, createApiClient, type ApiClient, type Credentials } from './api-client.js';

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

type Shape = Record<string, z.ZodTypeAny>;
interface ToolDef {
  description: string;
  input: Shape;
  run: (api: ApiClient, args: Record<string, unknown>) => Promise<unknown>;
}

/** Catálogo de tools (SPEC-06). Cada tool es solo un cliente de la API REST: sin acceso a la BD. */
export const TOOLS: Record<AiToolName, ToolDef> = {
  search_third_parties: {
    description: 'Busca clientes y proveedores por nombre o RUC.',
    input: { q: z.string().max(100).optional().describe('Texto a buscar'), kind: z.enum(['customer', 'supplier']).optional(), limit: z.number().int().min(1).max(50).optional() },
    run: (api, a) => api.get('/third-parties', a),
  },
  search_products: {
    description: 'Busca productos por nombre o SKU; incluye precio, ITBMS y existencias.',
    input: { q: z.string().max(100).optional(), limit: z.number().int().min(1).max(50).optional() },
    run: (api, a) => api.get('/products', a),
  },
  get_stock: {
    description: 'Existencias por bodega, con costo promedio y valor.',
    input: { productId: uuid.optional(), q: z.string().max(100).optional() },
    run: (api, a) => api.get('/inventory/stock', a),
  },
  list_invoices: {
    description: 'Lista facturas, opcionalmente filtradas por cliente o texto.',
    input: { customerId: uuid.optional(), q: z.string().max(100).optional(), limit: z.number().int().min(1).max(50).optional() },
    run: (api, a) => api.get('/invoices', a),
  },
  list_sales_orders: {
    description: 'Lista pedidos de venta por estado.',
    input: { status: z.enum(['draft', 'confirmed', 'invoiced', 'cancelled']).optional(), q: z.string().max(100).optional() },
    run: (api, a) => api.get('/sales/orders', a),
  },
  get_trial_balance: {
    description: 'Balance de prueba de la empresa activa (solo asientos posteados).',
    input: { from: isoDate.optional(), to: isoDate.optional() },
    run: (api, a) => api.get('/reports/trial-balance', a),
  },
  get_income_statement: {
    description: 'Estado de resultados en un rango de fechas.',
    input: { from: isoDate.optional(), to: isoDate.optional() },
    run: (api, a) => api.get('/reports/income-statement', a),
  },
  get_receivables_aging: {
    description: 'Cartera por edades (cuentas por cobrar por cliente).',
    input: {},
    run: (api) => api.get('/reports/receivables-aging'),
  },
  get_dashboard_kpis: {
    description: 'KPIs: ventas del mes, cartera, valor de inventario, pedidos abiertos, stock bajo.',
    input: {},
    run: (api) => api.get('/dashboard/kpis'),
  },
  get_sales_forecast: {
    description:
      'Proyección de ventas (monto) o de demanda de un producto (unidades) para 30, 60 o 90 días, con banda de confianza del 80 % (low/high). Es una estimación, no un dato real.',
    input: { horizon: z.union([z.literal(30), z.literal(60), z.literal(90)]).optional().describe('Días a proyectar (30 por defecto)'), productId: uuid.optional().describe('Producto; sin él se proyecta el monto total de ventas') },
    run: (api, a) => api.get('/reports/forecast/sales', a),
  },
  get_stockout_forecast: {
    description: 'Riesgo de quiebre de stock por producto: consumo diario, días de cobertura, fecha estimada de quiebre, cantidad sugerida a reponer y estado (critical/warning/ok).',
    input: {},
    run: (api) => api.get('/reports/forecast/stockout'),
  },
  get_cashflow_forecast: {
    description: 'Cobranza esperada de facturas pendientes por semana (8 semanas), más allá y vencidas por tramo, ponderada por probabilidad de cobro. Es un estimado: no hay registro de pagos.',
    input: {},
    run: (api) => api.get('/reports/forecast/cashflow'),
  },
  create_third_party: {
    description: 'Crea un cliente o proveedor. Requiere confirmación del usuario.',
    input: { name: z.string().min(2).max(200), kind: z.enum(['customer', 'supplier', 'both']).default('customer'), taxId: z.string().optional(), email: z.string().email().optional(), phone: z.string().optional(), paymentTermsDays: z.number().int().min(0).max(365).optional() },
    run: (api, a) => api.post('/third-parties', a),
  },
  create_sales_order: {
    description: 'Crea un pedido de venta en borrador. Requiere confirmación del usuario.',
    input: { customerId: uuid, warehouseId: uuid, lines: z.array(z.object({ productId: uuid, quantity: z.number().positive(), unitPrice: z.number().nonnegative().optional() })).min(1) },
    run: (api, a) => api.post('/sales/orders', a),
  },
  confirm_sales_order: {
    description: 'Confirma un pedido en borrador. Requiere confirmación del usuario.',
    input: { orderId: uuid },
    run: (api, a) => api.post(`/sales/orders/${a.orderId}/confirm`),
  },
  invoice_sales_order: {
    description: 'Factura un pedido confirmado: descuenta stock y genera asientos. Requiere confirmación del usuario.',
    input: { orderId: uuid },
    run: (api, a) => api.post(`/sales/orders/${a.orderId}/invoice`),
  },
  create_inventory_movement: {
    description: 'Registra una entrada, salida o ajuste de inventario. Requiere confirmación del usuario.',
    input: { type: z.enum(['in', 'out', 'adjust']), warehouseId: uuid, productId: uuid, quantity: z.number().finite().refine((v) => v !== 0, 'La cantidad no puede ser 0'), unitCost: z.number().nonnegative().optional(), reference: z.string().max(120).optional() },
    run: (api, a) => api.post('/inventory/movements', a),
  },
};

export function toolResult(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

export function toolError(e: unknown) {
  // Solo se devuelve al agente el error de negocio de la API; los errores de infraestructura no filtran detalles internos
  const body =
    e instanceof ApiError
      ? { status: e.status, code: (e.body as { code?: string })?.code ?? 'api_error', detail: String((e.body as { detail?: string })?.detail ?? '').slice(0, 300) }
      : { status: 502, code: 'upstream_unavailable', detail: 'La API de CuadraERP no respondió correctamente' };
  if (!(e instanceof ApiError)) console.error('[cuadra-mcp] error de infraestructura', e);
  return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(body) }] };
}

/** Ejecuta una tool directamente (lo usa el orquestador vía MCP y también las pruebas). */
export async function runTool(name: AiToolName, args: Record<string, unknown>, creds: Credentials) {
  const def = TOOLS[name];
  const parsed = z.object(def.input).parse(args);
  return def.run(createApiClient(creds), parsed);
}

export function buildServer(creds: Credentials) {
  const server = new McpServer({ name: 'cuadra-mcp', version: '0.1.0' });
  const api = createApiClient(creds);

  for (const [name, def] of Object.entries(TOOLS) as [AiToolName, ToolDef][]) {
    const policy = AI_TOOL_POLICY[name];
    server.registerTool(
      name,
      {
        description: `${def.description} [permiso: ${policy.permission}]`,
        inputSchema: def.input,
        annotations: { readOnlyHint: policy.readOnly, destructiveHint: !policy.readOnly, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          return toolResult(await def.run(api, args));
        } catch (e) {
          return toolError(e);
        }
      },
    );
  }

  server.registerResource('me', 'cuadra://me', { description: 'Usuario, empresa activa, rol, permisos y módulos', mimeType: 'application/json' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await api.get('/auth/me')) }],
  }));
  server.registerResource('chart-of-accounts', 'cuadra://chart-of-accounts', { description: 'Plan de cuentas NIIF de la empresa activa', mimeType: 'application/json' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await api.get('/accounting/accounts')) }],
  }));
  return server;
}
