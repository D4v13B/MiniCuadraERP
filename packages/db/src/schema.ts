/** Tipos Drizzle que reflejan migrations/*.sql (SPEC-04). Las migraciones SQL son la fuente de verdad. */
import { pgTable, uuid, text, numeric, integer, boolean, timestamp, date, jsonb, bigserial, primaryKey } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const tenantId = () => uuid('tenant_id').notNull();
const companyId = () => uuid('company_id').notNull();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  planModules: text('plan_modules').array().notNull(),
  createdAt: createdAt(),
});

export const companies = pgTable('companies', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  taxId: text('tax_id').notNull(),
  currency: text('currency').notNull(),
  invoicePrefix: text('invoice_prefix').notNull(),
  nextInvoiceNumber: integer('next_invoice_number').notNull(),
  createdAt: createdAt(),
});

export const branches = pgTable('branches', { id: id(), tenantId: tenantId(), companyId: companyId(), name: text('name').notNull() });

export const users = pgTable('users', {
  id: id(),
  tenantId: tenantId(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  active: boolean('active').notNull(),
  createdAt: createdAt(),
});

export const userCompanyRoles = pgTable(
  'user_company_roles',
  { userId: uuid('user_id').notNull(), companyId: companyId(), tenantId: tenantId(), role: text('role').notNull() },
  (t) => [primaryKey({ columns: [t.userId, t.companyId] })],
);

export const apiKeys = pgTable('api_keys', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  userId: uuid('user_id').notNull(),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  keyHash: text('key_hash').notNull(),
  permissions: text('permissions').array().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const thirdParties = pgTable('third_parties', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  taxId: text('tax_id'),
  email: text('email'),
  phone: text('phone'),
  address: text('address'),
  paymentTermsDays: integer('payment_terms_days').notNull(),
  createdAt: createdAt(),
});

export const products = pgTable('products', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  unitPrice: numeric('unit_price').notNull(),
  taxRate: numeric('tax_rate').notNull(),
  avgCost: numeric('avg_cost').notNull(),
  isStockable: boolean('is_stockable').notNull(),
  createdAt: createdAt(),
});

export const warehouses = pgTable('warehouses', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  branchId: uuid('branch_id').notNull(),
  name: text('name').notNull(),
});

export const stockLevels = pgTable(
  'stock_levels',
  {
    tenantId: tenantId(),
    companyId: companyId(),
    warehouseId: uuid('warehouse_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity').notNull(),
  },
  (t) => [primaryKey({ columns: [t.warehouseId, t.productId] })],
);

export const stockMovements = pgTable('stock_movements', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  warehouseId: uuid('warehouse_id').notNull(),
  productId: uuid('product_id').notNull(),
  type: text('type').notNull(),
  quantity: numeric('quantity').notNull(),
  unitCost: numeric('unit_cost').notNull(),
  reference: text('reference'),
  sourceId: uuid('source_id'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
});

export const accounts = pgTable('accounts', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  systemRole: text('system_role'),
  isPostable: boolean('is_postable').notNull(),
});

export const fiscalPeriods = pgTable('fiscal_periods', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  year: integer('year').notNull(),
  month: integer('month').notNull(),
  status: text('status').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

export const journalEntries = pgTable('journal_entries', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  number: integer('number'),
  date: date('date').notNull(),
  description: text('description').notNull(),
  source: text('source').notNull(),
  sourceId: uuid('source_id'),
  status: text('status').notNull(),
  reversalOf: uuid('reversal_of'),
  createdBy: uuid('created_by'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const journalLines = pgTable('journal_lines', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  entryId: uuid('entry_id').notNull(),
  accountId: uuid('account_id').notNull(),
  debit: numeric('debit').notNull(),
  credit: numeric('credit').notNull(),
  description: text('description'),
});

export const salesOrders = pgTable('sales_orders', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  customerId: uuid('customer_id').notNull(),
  warehouseId: uuid('warehouse_id').notNull(),
  status: text('status').notNull(),
  notes: text('notes'),
  subtotal: numeric('subtotal').notNull(),
  tax: numeric('tax').notNull(),
  total: numeric('total').notNull(),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
});

export const salesOrderLines = pgTable('sales_order_lines', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  orderId: uuid('order_id').notNull(),
  productId: uuid('product_id').notNull(),
  quantity: numeric('quantity').notNull(),
  unitPrice: numeric('unit_price').notNull(),
  taxRate: numeric('tax_rate').notNull(),
  lineSubtotal: numeric('line_subtotal').notNull(),
  lineTax: numeric('line_tax').notNull(),
});

export const invoices = pgTable('invoices', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  orderId: uuid('order_id').notNull(),
  customerId: uuid('customer_id').notNull(),
  number: text('number').notNull(),
  issueDate: date('issue_date').notNull(),
  dueDate: date('due_date').notNull(),
  subtotal: numeric('subtotal').notNull(),
  tax: numeric('tax').notNull(),
  total: numeric('total').notNull(),
  costTotal: numeric('cost_total').notNull(),
  status: text('status').notNull(),
  journalEntryId: uuid('journal_entry_id'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
});

export const invoiceLines = pgTable('invoice_lines', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  invoiceId: uuid('invoice_id').notNull(),
  productId: uuid('product_id').notNull(),
  description: text('description').notNull(),
  quantity: numeric('quantity').notNull(),
  unitPrice: numeric('unit_price').notNull(),
  taxRate: numeric('tax_rate').notNull(),
  lineSubtotal: numeric('line_subtotal').notNull(),
  lineTax: numeric('line_tax').notNull(),
  unitCost: numeric('unit_cost').notNull(),
});

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  tenantId: tenantId(),
  companyId: uuid('company_id'),
  userId: uuid('user_id'),
  channel: text('channel').notNull(),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  before: jsonb('before'),
  after: jsonb('after'),
  requestId: text('request_id'),
  createdAt: createdAt(),
});

export const aiConversations = pgTable('ai_conversations', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  userId: uuid('user_id').notNull(),
  title: text('title').notNull(),
  /** SPEC-08: 'chat' | 'voice' (migración 003). */
  channel: text('channel').notNull().default('chat'),
  createdAt: createdAt(),
});

export const aiMessages = pgTable('ai_messages', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  conversationId: uuid('conversation_id').notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  citations: jsonb('citations').notNull(),
  createdAt: createdAt(),
});

export const aiToolCalls = pgTable('ai_tool_calls', {
  id: id(),
  tenantId: tenantId(),
  companyId: companyId(),
  userId: uuid('user_id').notNull(),
  conversationId: uuid('conversation_id').notNull(),
  tool: text('tool').notNull(),
  args: jsonb('args').notNull(),
  status: text('status').notNull(),
  result: jsonb('result'),
  createdAt: createdAt(),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
});
