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
| GET | `/reports/forecast/sales?horizon=30\|60\|90&productId=` | `reports:sales` |
| GET | `/reports/forecast/stockout` | `inventory:read` |
| GET | `/reports/forecast/cashflow` | `reports:read` |
| GET | `/dashboard/kpis` | `dashboard:read` |
| GET | `/audit-log` | `audit:read` |

## Predicciones (SPEC-08)
Fechas `YYYY-MM-DD`; montos con 2 decimales. Query validada con `ForecastQuery` (Zod): `horizon` ∈ {30, 60, 90} (por defecto 30), `productId` uuid opcional; otro valor → `400 validation_error`. Un `productId` de otra empresa → `404 not_found`.

`GET /reports/forecast/sales` (BR-FC-001) → `200`
```json
{
  "horizon": 30,
  "productId": null,
  "metric": "amount",
  "method": "linear_trend_weekday",
  "confidence": 0.8,
  "asOf": "2026-12-14",
  "history":  [{ "date": "2026-06-17", "value": 1520.40 }],
  "forecast": [{ "date": "2026-12-15", "value": 1890.10, "low": 1402.55, "high": 2377.65 }],
  "totals":   { "value": 56703.00, "low": 42076.50, "high": 71329.50 }
}
```
`metric` es `"amount"` (subtotal) sin `productId` y `"quantity"` (unidades) con `productId`.

`GET /reports/forecast/stockout` (BR-FC-002) → `200`
```json
{
  "asOf": "2026-12-14",
  "windowDays": 28, "leadTimeDays": 14, "safetyDays": 7,
  "items": [{
    "productId": "uuid", "sku": "LAP-001", "name": "Laptop 14\"",
    "stock": 6, "avgDailyConsumption": 1.25,
    "coverageDays": 4.8, "stockoutDate": "2026-12-18",
    "reorderQty": 21, "status": "critical"
  }]
}
```
`status` ∈ `critical | warning | ok`; ordenados por `coverageDays` ascendente (`null` al final). `coverageDays` y `stockoutDate` son `null` si el consumo es 0.

`GET /reports/forecast/cashflow` (BR-FC-003) → `200`
```json
{
  "asOf": "2026-12-14",
  "estimated": true,
  "note": "estimado: no hay registro de pagos",
  "probabilityTable": [
    { "fromDays": 0,  "toDays": 30,   "probability": 0.90 },
    { "fromDays": 31, "toDays": 60,   "probability": 0.70 },
    { "fromDays": 61, "toDays": 90,   "probability": 0.50 },
    { "fromDays": 91, "toDays": null, "probability": 0.25 }
  ],
  "weeks": [{ "weekStart": "2026-12-14", "weekEnd": "2026-12-20", "count": 3, "amount": 1284.00, "expected": 1155.60 }],
  "beyond":  { "count": 1, "amount": 500.00, "expected": 450.00 },
  "overdue": {
    "count": 4, "amount": 3210.00, "expected": 2140.50,
    "buckets": [{ "range": "1-30", "count": 2, "amount": 1000.00, "probability": 0.90, "expected": 900.00 }]
  },
  "totals": { "amount": 4994.00, "expected": 3746.10 }
}
```
`weeks` siempre tiene 8 elementos (con ceros si no hay facturas). Tramos de `overdue.buckets`: `1-30`, `31-60`, `61-90`, `90+` (los mismos de BR-SALES-005).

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
| POST | `/voice/session` | Crea una sesión de voz (SPEC-08, BR-AI-007) |
| POST | `/voice/tool-call` | Ejecuta una tool pedida por la sesión de voz (BR-AI-001, BR-AI-006) |
| POST | `/voice/transcript` | Guarda turnos de la transcripción en la conversación de voz |

### Modo llamada (SPEC-08)
Las tres rutas aplican el límite por minuto de BR-AI-004. Errores comunes: `401 unauthorized`, `403 forbidden` (sin `ai:use`), `429 rate_limited`.

`POST /voice/session`
- Body: `{ "sdp": "<SDP offer>", "conversationId"?: "uuid" }`
- Verifica la cuota diaria del tenant (`429 rate_limited` si está agotada), crea la sesión en OpenAI con las tools permitidas y registra una conversación con canal `voice`.
- `201` → `{ "sessionId": "string", "conversationId": "uuid", "sdp": "<SDP answer>", "provider": "live|realtime", "model": "gpt-live-1.1", "delegateModel": "gpt-6.3-astra", "tools": ["get_stock", "…"], "expiresAt": "ISO-8601 (creación + 600 s)" }`
- La respuesta **no** incluye la API key (BR-AI-007). Fallo del proveedor → `502 voice_provider_error`.

`POST /voice/tool-call`
- Body: `{ "sessionId": "string", "conversationId": "uuid", "callId": "string", "name": "string", "arguments": "<JSON en texto, tal como lo emite el modelo>" }`
- `200` con uno de:
  - lectura → `{ "status": "ok", "output": "<resultado, máx. 6000 caracteres>" }`
  - escritura → `{ "status": "pending_confirmation", "toolCallId": "uuid" }` (crea `ai_tool_calls` `pending`; se aprueba con `POST /tool-calls/:id/approve`)
  - tool no permitida, argumentos inválidos (AJV) o error de la API → `{ "status": "error", "code": "tool_not_allowed|validation_error|<código de la API>", "detail": "…" }`
- El frontend reenvía la respuesta a la sesión como `function_call_output`.
- Sesión vencida (después de `expiresAt`) o de otro usuario → `409 invalid_state` / `404 not_found`.

`POST /voice/transcript`
- Body: `{ "sessionId": "string", "conversationId": "uuid", "turns": [{ "role": "user|assistant", "text": "string", "at": "ISO-8601" }] }`
- `204`. Guarda los turnos en `ai_messages` de la conversación de voz (visible en `GET /conversations`).
