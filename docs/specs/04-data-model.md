# SPEC-04 — Modelo de datos

PostgreSQL 16 + `pgvector` + `pgcrypto`. Migraciones SQL en `packages/db/migrations`; tipos Drizzle en `packages/db/src/schema.ts`.

## Roles de base de datos
| Rol | Uso | RLS |
|---|---|---|
| `cuadra_owner` | Migraciones, seeds | Dueño de las tablas (no aplica RLS) |
| `cuadra_app` | API y orquestador | **Sujeto a RLS**, sin `BYPASSRLS`, sin `UPDATE/DELETE` en `audit_log` |

## Diagrama ER
```mermaid
erDiagram
  tenants ||--o{ companies : tiene
  companies ||--o{ branches : tiene
  tenants ||--o{ users : tiene
  users ||--o{ user_company_roles : asignado
  companies ||--o{ user_company_roles : en
  users ||--o{ api_keys : crea
  companies ||--o{ third_parties : ""
  companies ||--o{ products : ""
  branches ||--o{ warehouses : ""
  warehouses ||--o{ stock_levels : ""
  products ||--o{ stock_levels : ""
  products ||--o{ stock_movements : ""
  third_parties ||--o{ sales_orders : cliente
  sales_orders ||--|{ sales_order_lines : ""
  sales_orders ||--o| invoices : genera
  invoices ||--|{ invoice_lines : ""
  invoices ||--o| journal_entries : contabiliza
  companies ||--o{ accounts : "plan unificado"
  companies ||--o{ fiscal_periods : ""
  journal_entries ||--|{ journal_lines : ""
  accounts ||--o{ journal_lines : ""
  companies ||--o{ audit_log : ""
  ai_documents ||--|{ ai_chunks : ""
  ai_conversations ||--o{ ai_messages : ""
  ai_conversations ||--o{ ai_tool_calls : ""
```

## Tablas
| Tabla | Columnas clave | Alcance RLS |
|---|---|---|
| `tenants` | `id, name, plan_modules text[]` | tenant |
| `companies` | `id, tenant_id, name, tax_id, currency, invoice_prefix, next_invoice_number` | tenant |
| `branches` | `id, tenant_id, company_id, name` | empresa |
| `users` | `id, tenant_id, email (único), name, password_hash, active` | tenant |
| `user_company_roles` | `user_id, company_id, tenant_id, role` | tenant |
| `refresh_tokens` | `id, user_id, token_hash, expires_at, revoked_at` | lookup vía función `SECURITY DEFINER` |
| `api_keys` | `id, tenant_id, company_id, user_id, name, prefix, key_hash, permissions text[], revoked_at` | empresa |
| `third_parties` | `id, tenant_id, company_id, kind (customer/supplier/both), name, tax_id, email, payment_terms_days` | empresa |
| `products` | `id, …, sku (único por empresa), name, unit_price, tax_rate, avg_cost, is_stockable` | empresa |
| `warehouses` | `id, …, branch_id, name` | empresa |
| `stock_levels` | `warehouse_id, product_id, quantity CHECK (quantity >= 0)` | empresa |
| `stock_movements` | `id, …, type (in/out/adjust/sale), quantity (con signo), unit_cost, reference, source_id, created_by` | empresa |
| `sales_orders` / `sales_order_lines` | `status, customer_id, warehouse_id, subtotal, tax, total` / `product_id, quantity, unit_price, tax_rate, line_subtotal, line_tax` | empresa |
| `invoices` | `order_id (único), customer_id, number (único por empresa), issue_date, due_date, subtotal, tax, total, cost_total, status (issued/paid/void), journal_entry_id` | empresa |
| `invoice_lines` | `invoice_id, product_id, description, quantity, unit_price, tax_rate, line_subtotal, line_tax, unit_cost` | empresa |
| `accounts` | `id, …, code (único por empresa), name, type (asset/liability/equity/income/expense), system_role` | empresa |
| `fiscal_periods` | `year, month, status (open/closed)` | empresa |
| `journal_entries` | `number, date, description, source (manual/invoice/inventory/reversal), source_id, status (draft/posted), reversal_of` | empresa |
| `journal_lines` | `entry_id, account_id, debit, credit CHECK (debit>=0 AND credit>=0 AND (debit=0 OR credit=0))` | empresa |
| `audit_log` | `user_id, channel, action, entity, entity_id, before jsonb, after jsonb, request_id, created_at` | empresa, append-only |
| `ai_documents` / `ai_chunks` | `source, title` / `heading, content, embedding vector(1536)`, índice HNSW coseno; `tenant_id NULL` = global | global + tenant |
| `ai_conversations` / `ai_messages` / `ai_tool_calls` | `user_id`, `channel` (`chat`/`voice`, por defecto `chat`; migración `003`, SPEC-08) / `role, content, citations` / `tool, args, status (pending/approved/rejected/executed/failed), result` | empresa + usuario |
| `ai_usage` | `tenant_id, day, tokens` | tenant |

## Inmutabilidad en BD
- `journal_entries`: un trigger rechaza `UPDATE` sobre asientos `posted` y valida que cuadren al postear (BR-ACC-001/002).
- `stock_movements` y `audit_log`: `cuadra_app` solo tiene `SELECT, INSERT` (sin `UPDATE/DELETE`) (BR-INV-002, BR-AUD-002).

## Políticas RLS (patrón)
```sql
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_isolation ON products
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
-- app_tenant_id() = nullif(current_setting('app.tenant_id', true), '')::uuid
```
Si no se fija el contexto, `app_tenant_id()` es `NULL` y **ninguna fila es visible** (falla cerrada).

## Funciones `SECURITY DEFINER` (pre-autenticación)
- `auth_find_user(email)`: devuelve `id, tenant_id, password_hash, active` para el login.
- `auth_find_api_key(prefix)`: resuelve una API key.
- `auth_refresh_token_*`: emite, consume y revoca refresh tokens.
