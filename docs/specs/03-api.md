# SPEC-03 — API REST (`bussiness-api`)

- Base: `http://localhost:4000/api/v1` · OpenAPI 3.1 generado desde Zod: `GET /api/v1/openapi.json`, UI en `/docs`.
- Autenticación: `Authorization: Bearer <JWT>` **o** `X-API-Key: ck_<prefijo>_<secreto>`.
- Contexto: `X-Company-Id: <uuid>` (opcional; si falta, se usa la primera empresa del usuario).
- Errores: `application/problem+json` → `{ type, title, status, detail, code, requestId, errors? }`.
- Códigos: `400 validation_error`, `401 unauthorized`, `403 forbidden | module_not_in_plan | company_not_allowed`, `404 not_found`, `409 conflict | insufficient_stock | invalid_state | period_closed`, `422 unbalanced_entry`, `429 rate_limited`, `501 module_not_implemented`.
- Paginación: `?limit=50&offset=0&q=` → `{ data: [], total }`.

## Auth y contexto
| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| POST | `/auth/login` | público | `{email,password}` → `{accessToken, refreshToken, user}` |
| POST | `/auth/refresh` | público | Rota el refresh token |
| POST | `/auth/logout` | refresh token | Revoca el refresh token (el refresh token es la credencial) |
| GET | `/auth/me` | autenticado | Usuario, empresas, rol y permisos en la empresa activa, módulos del plan |
| GET | `/auth/oidc/login` · `/auth/oidc/callback` | público | SSO OIDC (code + PKCE) |
| GET/POST/DELETE | `/admin/api-keys` | `admin:api_keys` | Gestión de API keys (el secreto se muestra una sola vez) |

## Maestros
| Método | Ruta | Permiso |
|---|---|---|
| GET | `/third-parties` · `/third-parties/:id` | `third_parties:read` |
| POST/PATCH | `/third-parties` · `/third-parties/:id` | `third_parties:write` |
| GET | `/products` · `/products/:id` | `products:read` |
| POST/PATCH | `/products` · `/products/:id` | `products:write` |
| GET | `/warehouses` | `inventory:read` |

## Inventario
| Método | Ruta | Permiso | Notas |
|---|---|---|---|
| GET | `/inventory/stock?productId=&warehouseId=` | `inventory:read` | Existencias + costo promedio + valor |
| GET | `/inventory/movements` | `inventory:read` | |
| POST | `/inventory/movements` | `inventory:write` | `{type: in\|out\|adjust, warehouseId, productId, quantity, unitCost?, reference?}` · BR-INV-001..004 |

## Ventas
| Método | Ruta | Permiso | Notas |
|---|---|---|---|
| GET | `/sales/orders` · `/sales/orders/:id` | `sales:order:read` | |
| POST | `/sales/orders` | `sales:order:write` | `{customerId, warehouseId, lines:[{productId, quantity, unitPrice?}]}` |
| PATCH | `/sales/orders/:id` | `sales:order:write` | Mismo body que POST; solo `draft` (BR-SALES-006), si no 409 |
| POST | `/sales/orders/:id/confirm` · `/cancel` | `sales:order:write` | BR-SALES-001 |
| POST | `/sales/orders/:id/invoice` | `sales:invoice:create` | BR-SALES-002/003 → factura + asientos |
| GET | `/invoices` · `/invoices/:id` | `sales:invoice:read` | |
| POST | `/invoices/:id/send` | `sales:invoice:create` | Envía la factura por SMTP |

## Contabilidad y reportes
| Método | Ruta | Permiso |
|---|---|---|
| GET | `/accounting/accounts` | `accounting:read` |
| GET | `/accounting/journal-entries` · `/:id` | `accounting:read` |
| POST | `/accounting/journal-entries` | `accounting:journal:write` (borrador) |
| POST | `/accounting/journal-entries/:id/post` | `accounting:journal:post` |
| POST | `/accounting/journal-entries/:id/reverse` | `accounting:journal:post` |
| GET | `/accounting/periods` · POST `/accounting/periods/:id/close` | `accounting:read` / `accounting:period:close` |
| GET | `/reports/trial-balance?from&to` | `reports:read` |
| GET | `/reports/income-statement?from&to` | `reports:read` |
| GET | `/reports/balance-sheet?asOf` | `reports:read` |
| GET | `/reports/receivables-aging` | `reports:read` |
| GET | `/reports/sales-summary?from&to` | `reports:sales` |
| GET | `/reports/inventory-valuation` | `inventory:read` |
| GET | `/dashboard/kpis` | `dashboard:read` |
| GET | `/audit-log` | `audit:read` |

## Módulos opcionales
`GET /modules/:module` (permiso: `dashboard:read`; `restaurant`, `projects`, `cooperative`): `403 module_not_in_plan` si no está en el plan; `501 module_not_implemented` si está.

## Orquestador IA (`ai-orchestrator`, `http://localhost:4100/api/ai`)
Todas requieren JWT válido y el permiso `ai:use`.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/chat` | `{conversationId?, message}` → `text/event-stream` con eventos `conversation`, `citation`, `token`, `tool_call`, `tool_result`, `tool_proposed`, `done`, `error` |
| GET | `/conversations` · `/conversations/:id` | Historial |
| POST | `/tool-calls/:id/approve` · `/reject` | Confirma o rechaza la acción propuesta (BR-AI-002) |
| GET | `/usage` | Consumo de tokens del día |
