/** Tipos de respuesta de la API (SPEC-03). Las entradas usan los schemas de @cuadra/shared. */

export interface Company {
  id: string;
  name: string;
  tax_id: string | null;
  currency: string;
  role: string;
}

export interface Me {
  user: { id: string; email: string; name: string };
  tenantId: string;
  activeCompanyId: string;
  role: string;
  permissions: string[];
  modules: string[];
  companies: Company[];
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; name: string };
}

export interface List<T> {
  data: T[];
  total?: number;
}

export type ThirdPartyKind = 'customer' | 'supplier' | 'both';
export interface ThirdParty {
  id: string;
  kind: ThirdPartyKind;
  name: string;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  address?: string | null;
  paymentTermsDays: number;
}
export interface ThirdPartyDetail extends ThirdParty {
  receivable: number;
  invoices: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  unitPrice: number;
  taxRate: number;
  avgCost: number;
  isStockable: boolean;
  stock: number;
}

export interface Warehouse {
  id: string;
  name: string;
  branch: string | null;
}

export interface StockRow {
  product_id: string;
  sku: string;
  name: string;
  warehouse_id: string;
  warehouse: string;
  quantity: number;
  avg_cost: number;
  value: number;
}

export type MovementType = 'in' | 'out' | 'adjust';
export interface Movement {
  id: string;
  created_at: string;
  type: MovementType;
  quantity: number;
  unit_cost: number;
  reference: string | null;
  sku: string;
  product: string;
  warehouse: string;
}

export interface MovementResult {
  quantity: number;
  avgCost: number;
  journalEntry: unknown;
}

export interface ValuationRow {
  sku: string;
  name: string;
  quantity: number;
  avg_cost: number;
  value: number;
}

export type OrderStatus = 'draft' | 'confirmed' | 'invoiced' | 'cancelled';
export interface SalesOrder {
  id: string;
  status: OrderStatus;
  created_at: string;
  subtotal: number;
  tax: number;
  total: number;
  customer_name: string;
  invoice_number: string | number | null;
}
export interface SalesOrderLine {
  product_id: string;
  product_name: string;
  sku: string;
  qty: number;
  unit_price: number | string;
  line_subtotal: number | string;
  line_tax: number | string;
  tax_rate?: number | string;
}
export interface SalesOrderDetail extends SalesOrder {
  customer_id: string;
  warehouse_id: string;
  notes?: string | null;
  lines: SalesOrderLine[];
}

export interface InvoiceResult {
  id: string;
  number: string | number;
  total: number;
  journalEntry: unknown;
}

export interface Invoice {
  id: string;
  number: string | number;
  issue_date: string;
  due_date: string;
  subtotal: number;
  tax: number;
  total: number;
  status: string;
  customer_name: string;
}
export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  line_subtotal: number;
  line_tax: number;
}
export interface InvoiceDetail extends Invoice {
  customer_email: string | null;
  customer_tax_id?: string | null;
  company_name?: string;
  lines: InvoiceLine[];
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  system_role: string | null;
  is_postable: boolean;
  debit: number;
  credit: number;
  balance: number;
}

export interface JournalEntry {
  id: string;
  number: number | null;
  date: string;
  description: string;
  source: string;
  status: 'draft' | 'posted';
  total: number;
}
export interface JournalLine {
  code: string;
  name: string;
  debit: number;
  credit: number;
  description?: string | null;
}
export interface JournalEntryDetail extends JournalEntry {
  reversal_of?: string | null;
  posted_at?: string | null;
  lines: JournalLine[];
}

export interface Period {
  id: string;
  year: number;
  month: number;
  status: 'open' | 'closed';
  closed_at: string | null;
}

export interface TrialBalance {
  data: Array<{ code: string; name: string; type?: string; debit: number; credit: number }>;
  totals: { debit: number; credit: number; balanced: boolean };
}
export interface StatementLine {
  code: string;
  name: string;
  amount: number;
}
export interface IncomeStatement {
  from?: string;
  to?: string;
  income: StatementLine[];
  expenses: StatementLine[];
  totalIncome: number;
  totalExpenses: number;
  netIncome: number;
}
export interface BalanceSheet {
  asOf?: string;
  assets: StatementLine[];
  liabilities: StatementLine[];
  equity: StatementLine[];
  totals: { assets: number; liabilities: number; equity: number; balanced: boolean };
}
export interface AgingRow {
  customer: string;
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90_plus: number;
  overdue: number;
  total: number;
}

export interface Kpis {
  sales_month: number;
  sales_prev_month: number;
  invoices_month: number;
  receivables: number;
  overdue: number;
  inventory_value: number;
  open_orders: number;
  gross_margin_month: number;
  lowStock: Array<{ sku: string; name: string; quantity: number }>;
  salesTrend: Array<{ day: string; sales: number }>;
  recentInvoices: Array<{ id: string; number: string | number; issue_date: string; total: number; customer: string }>;
}

export interface AuditRow {
  id: number;
  createdAt: string;
  channel: string;
  action: string;
  entity: string;
  entityId: string | null;
  userId: string | null;
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  permissions: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
export interface ApiKeyCreated extends ApiKey {
  secret: string;
}

/* ------------------------- Predicciones (SPEC-08) ------------------------- */

export type ForecastHorizon = 30 | 60 | 90;

/** GET /reports/forecast/sales (BR-FC-001). `insufficientData` = menos de 14 días con ventas: sin proyección. */
export interface SalesForecast {
  horizon: ForecastHorizon;
  productId: string | null;
  /** `amount` (USD, sin producto) o `quantity` (unidades del producto). */
  metric: 'amount' | 'quantity';
  method: string;
  confidence: number;
  asOf: string;
  insufficientData: boolean;
  history: Array<{ date: string; value: number }>;
  forecast: Array<{ date: string; value: number; low: number; high: number }>;
  totals: { value: number; low: number; high: number };
}

export type StockForecastStatus = 'critical' | 'warning' | 'ok';

export interface StockoutItem {
  productId: string;
  sku: string;
  name: string;
  stock: number;
  avgDailyConsumption: number;
  coverageDays: number | null;
  stockoutDate: string | null;
  reorderQty: number;
  status: StockForecastStatus;
}

/** GET /reports/forecast/stockout (BR-FC-002). */
export interface StockoutForecast {
  asOf: string;
  windowDays: number;
  leadTimeDays: number;
  safetyDays: number;
  items: StockoutItem[];
}

export interface CashflowAmounts {
  count: number;
  amount: number;
  expected: number;
}

/** GET /reports/forecast/cashflow (BR-FC-003). Siempre estimado: no hay registro de pagos. */
export interface CashflowForecast {
  asOf: string;
  estimated: true;
  note: string;
  probabilityTable: Array<{ fromDays: number; toDays: number | null; probability: number }>;
  weeks: Array<CashflowAmounts & { weekStart: string; weekEnd: string }>;
  beyond: CashflowAmounts;
  overdue: CashflowAmounts & {
    buckets: Array<{ range: string; count: number; amount: number; probability: number; expected: number }>;
  };
  totals: { amount: number; expected: number };
}
