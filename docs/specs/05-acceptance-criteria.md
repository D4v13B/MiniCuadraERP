# SPEC-05 — Criterios de aceptación

> Cada `AC-*` tiene al menos un test automatizado cuyo nombre contiene el ID (`grep -r "AC-SALES-002" apps packages`).
> Datos del seed: tenant **Demo**, empresas **Cuadra Panamá S.A.** (A) y **Cuadra Servicios S.A.** (B).
> Usuarios (`Demo123!`): `admin@demo.pa`, `contador@demo.pa`, `vendedor@demo.pa`, `cajero@demo.pa`, `operador@demo.pa`, `vendedor.b@demo.pa` (solo empresa B).

## Multi-tenant (TEN)
```gherkin
AC-TEN-001  Aislamiento por empresa en la API
  Dado vendedor@demo.pa con rol solo en la empresa A
  Cuando pide GET /third-parties/<id de un tercero de B> con X-Company-Id de A
  Entonces recibe 404

AC-TEN-002  Empresa no asignada
  Dado vendedor@demo.pa
  Cuando envía X-Company-Id de la empresa B
  Entonces recibe 403 company_not_allowed

AC-TEN-003  RLS a nivel de base de datos
  Dado una conexión con el rol cuadra_app y contexto de la empresa A
  Cuando ejecuta "SELECT * FROM products" sin WHERE
  Entonces solo obtiene productos de A
  Y sin contexto no obtiene ninguna fila

AC-TEN-004  Módulo fuera del plan
  Dado que el plan del tenant no incluye "restaurant"
  Cuando se pide GET /modules/restaurant
  Entonces recibe 403 module_not_in_plan
```

## RBAC
```gherkin
AC-RBAC-001  Vendedor no postea asientos
  Dado vendedor@demo.pa autenticado
  Cuando hace POST /accounting/journal-entries/:id/post
  Entonces recibe 403 forbidden

AC-RBAC-002  API key limitada
  Dado una API key creada con permisos ["products:read"]
  Cuando hace POST /products
  Entonces recibe 403 forbidden
  Y GET /products responde 200

AC-RBAC-003  Sin credenciales
  Cuando se llama cualquier endpoint protegido sin token
  Entonces recibe 401 unauthorized
```

## Inventario (INV)
```gherkin
AC-INV-001  Entrada con costo promedio
  Dado un producto con 10 u a costo promedio 5.00
  Cuando registra una entrada de 10 u a 7.00
  Entonces quedan 20 u con costo promedio 6.00
  Y se crea un asiento posteado Dr Inventario 70.00 / Cr CxP 70.00

AC-INV-002  No se permite stock negativo
  Dado un producto con 3 u
  Cuando registra una salida de 5 u
  Entonces recibe 409 insufficient_stock y el stock sigue en 3
```

## Ventas (SALES)
```gherkin
AC-SALES-001  Ciclo pedido → confirmación
  Cuando el vendedor crea un pedido con 2 líneas y lo confirma
  Entonces el pedido queda "confirmed" con subtotal, ITBMS 7 % y total correctos

AC-SALES-002  Facturación integrada
  Dado un pedido confirmado de 2 u de un producto con precio 100.00, costo promedio 60.00 e ITBMS 7 %
  Cuando se factura
  Entonces la factura tiene número consecutivo "FA-A-000001" (o el siguiente)
  Y el stock baja en 2 u
  Y hay un asiento posteado Dr CxC 214.00 / Cr Ingresos 200.00 / Cr ITBMS 14.00
  Y Dr Costo de ventas 120.00 / Cr Inventario 120.00
  Y el pedido queda "invoiced"
  Y el audit_log registra la facturación

AC-SALES-003  Atomicidad
  Dado un pedido confirmado cuya cantidad supera el stock
  Cuando se factura
  Entonces recibe 409 insufficient_stock
  Y no se crea factura, asiento ni movimiento, y el consecutivo no avanza

AC-SALES-004  Estados inválidos
  Cuando se intenta facturar un pedido en "draft"
  Entonces recibe 409 invalid_state
```

## Contabilidad (ACC)
```gherkin
AC-ACC-001  Asiento descuadrado
  Cuando el contador crea un asiento con débitos 100 y créditos 90
  Entonces recibe 422 unbalanced_entry

AC-ACC-002  Inmutabilidad
  Dado un asiento posteado
  Cuando se intenta postearlo de nuevo
  Entonces recibe 409 invalid_state

AC-ACC-003  Periodo cerrado
  Dado el periodo del mes actual cerrado
  Cuando se postea un asiento con fecha de ese mes
  Entonces recibe 409 period_closed

AC-ACC-004  Balance de prueba cuadra
  Después de cualquier secuencia de operaciones válidas
  El balance de prueba tiene Σ débitos = Σ créditos
```

## Auditoría (AUD)
```gherkin
AC-AUD-001  Trazabilidad por canal
  Cuando se crea un tercero vía JWT y otro vía API key
  Entonces audit_log tiene dos registros con channel "ui" y "api_key"
```

## IA / MCP / RAG
```gherkin
AC-AI-001  Tools filtradas por permisos
  Dado el operador (sin sales:invoice:create)
  Cuando el orquestador arma las tools para el LLM
  Entonces "invoice_sales_order" no está en la lista

AC-AI-002  Escrituras con confirmación
  Cuando el LLM solicita "create_third_party"
  Entonces se crea un ai_tool_call "pending" y NO se llama a la API
  Y solo al aprobarlo se ejecuta con el JWT del usuario

AC-AI-003  MCP con los mismos permisos
  Dado el token del vendedor
  Cuando llama la tool MCP "get_trial_balance"
  Entonces el resultado es un error 403 de la API

AC-AI-004  RAG con citas
  Dado los documentos de cuadra-user-guides indexados
  Cuando se pregunta "¿Cómo se factura un pedido?"
  Entonces el contexto recuperado incluye la sección de facturación y se emite un evento "citation"

AC-AI-005  Límite de uso
  Dado un usuario que superó AI_REQUESTS_PER_MINUTE
  Cuando envía otro mensaje
  Entonces recibe 429 rate_limited
```

## Criterios agregados tras la revisión del PR #11
```gherkin
AC-SALES-005  Cancelación
  Dado un pedido "confirmed"
  Cuando se cancela
  Entonces queda "cancelled"
  Y cancelar un pedido "invoiced" responde 409 invalid_state

AC-SALES-006  Vencimiento y cartera
  Dado un cliente con plazo de 30 días
  Cuando se le factura hoy
  Entonces due_date = hoy + 30 y la factura aparece en el tramo "current" (por vencer) de la cartera por edades

AC-SALES-007  Edición de borrador
  Dado un pedido "draft" con 1 línea
  Cuando se edita con PATCH y otra cantidad/otra línea
  Entonces las líneas se reemplazan, los totales se recalculan en el servidor
  Y audit_log registra "update" con before y after
  Y editar un pedido "confirmed" o "cancelled" responde 409 invalid_state
  Y un usuario de otra empresa recibe 404

AC-ACC-005  Reversa
  Dado un asiento posteado
  Cuando el contador lo reversa
  Entonces se crea un asiento posteado con débitos y créditos invertidos y reversal_of = asiento original

AC-AUD-002  Append-only
  Dado el rol cuadra_app
  Cuando intenta UPDATE o DELETE sobre audit_log o stock_movements
  Entonces PostgreSQL responde "permission denied"

AC-AUD-003  Canal no falsificable
  Dado un usuario con JWT que envía X-Cuadra-Channel: ai sin el token interno
  Cuando crea un tercero
  Entonces audit_log.channel = "ui"

AC-AI-006  MCP sin acceso a la BD
  El paquete cuadra-mcp no depende de @cuadra/db ni de pg (BR-AI-005)

AC-INT-001  Paridad de canales
  Dado el mismo usuario
  Cuando lista productos vía JWT, vía API key y vía la tool MCP search_products
  Entonces los tres devuelven los mismos IDs
```

## Predicciones (FC) — SPEC-08
```gherkin
AC-FC-001  Proyección de ventas con tendencia y banda
  Dado una serie diaria sintética de 90 días con tendencia creciente y patrón semanal
  Cuando se calcula la proyección con horizon 30
  Entonces la proyección tiene 30 días y su promedio es mayor que el de los últimos 30 días del histórico
  Y para cada día low <= value <= high, high - value = 1,28·σ de los residuos y low >= 0
  Y GET /reports/forecast/sales?horizon=45 responde 400 validation_error
  Y con productId la métrica es "quantity"

AC-FC-002  Quiebre de stock y cantidad sugerida
  Dado un producto con stock 6 y salidas de 35 u en los últimos 28 días (consumo 1,25 u/día)
  Cuando se pide GET /reports/forecast/stockout
  Entonces el producto tiene coverageDays 4.8, status "critical" y reorderQty 21
  Y un producto con stock 0 tiene status "critical"
  Y un producto con cobertura entre 7 y 21 días tiene status "warning"
  Y un producto sin salidas y stock > 0 tiene status "ok", coverageDays null y stockoutDate null

AC-FC-003  Cobranza esperada por semana
  Dado facturas "issued" que vencen en 3 días, en 20 días y en 70 días, y facturas vencidas hace 10, 45 y 120 días, y una factura "paid"
  Cuando se pide GET /reports/forecast/cashflow
  Entonces weeks tiene 8 semanas y las facturas por vencer caen en su semana con probabilidad 0,90 (la de 70 días va en beyond)
  Y las vencidas aparecen solo en overdue con probabilidades 0,90, 0,70 y 0,25
  Y la factura "paid" no aparece
  Y la respuesta tiene estimated = true y la nota "estimado: no hay registro de pagos"

AC-FC-004  Permisos y aislamiento de las predicciones
  Dado operador@demo.pa (sin reports:sales)
  Cuando pide GET /reports/forecast/sales
  Entonces recibe 403 forbidden
  Y vendedor.b@demo.pa (empresa B) no ve productos ni facturas de la empresa A en ninguno de los 3 endpoints
  Y las tools MCP get_sales_forecast, get_stockout_forecast y get_cashflow_forecast devuelven lo mismo que su endpoint con el mismo token
```

## IA — Modo llamada (SPEC-08)
```gherkin
AC-AI-007  Sesión de voz con permisos y sin exponer la clave
  Dado un usuario cuyos permisos efectivos no incluyen ai:use
  Cuando hace POST /api/ai/voice/session
  Entonces recibe 403 forbidden y no se llama al proveedor de voz
  Y dado el operador (con ai:use, sin sales:invoice:create), con el VoiceProvider fake
  Cuando crea una sesión
  Entonces responde 201 con sdp, sessionId y expiresAt
  Y las tools enviadas al proveedor son exactamente allowedTools(permisos del operador) y no incluyen "invoice_sales_order"
  Y el cuerpo de la respuesta no contiene la OPENAI_API_KEY

AC-AI-008  Escritura por voz queda pendiente
  Dado una sesión de voz del vendedor
  Cuando la sesión pide la tool "create_sales_order" vía POST /api/ai/voice/tool-call
  Entonces responde {status: "pending_confirmation", toolCallId}
  Y existe un ai_tool_call "pending" y NO se llamó a la API de negocio
  Y solo al aprobarlo con POST /tool-calls/:id/approve se crea el pedido
  Y una tool de lectura ("get_stock") devuelve {status: "ok"} con output de máximo 6000 caracteres

AC-AI-009  Límite de duración y transcripción
  Dado una sesión de voz creada hace más de 600 segundos
  Cuando se envía POST /api/ai/voice/tool-call
  Entonces recibe 409 invalid_state y no se ejecuta la tool
  Y al enviar POST /api/ai/voice/transcript con 2 turnos de una sesión vigente
  Entonces responde 204 y la conversación con canal "voice" tiene esos 2 mensajes en GET /conversations/:id
```

## Matriz de trazabilidad (regla → criterio)
| Regla | AC |
|---|---|
| BR-TEN-001..004 | AC-TEN-001..004 |
| BR-RBAC-001/002 | AC-RBAC-001, AC-RBAC-003, test unitario de la matriz de roles |
| BR-RBAC-003 | AC-RBAC-002 |
| BR-INV-001 | AC-INV-002 · BR-INV-002 → AC-AUD-002 · BR-INV-003/004 → AC-INV-001 |
| BR-SALES-001 | AC-SALES-001, 004, 005 · BR-SALES-002/003 → AC-SALES-002, 003 · BR-SALES-004 → AC-SALES-002 + unit `calcLine` · BR-SALES-005 → AC-SALES-006 · BR-SALES-006 → AC-SALES-007 |
| BR-ACC-001 | AC-ACC-001 · BR-ACC-002 → AC-ACC-002, 005 · BR-ACC-003 → AC-ACC-003 · BR-ACC-004 → AC-SALES-002 · BR-ACC-005/006 → AC-ACC-004 |
| BR-AUD-001 | AC-AUD-001, 003 · BR-AUD-002 → AC-AUD-002 |
| BR-AI-001 | AC-AI-001, 003 · BR-AI-002 → AC-AI-002 · BR-AI-003 → AC-AI-004 · BR-AI-004 → AC-AI-005 · BR-AI-005 → AC-AI-006 · BR-AI-006 → AC-AI-008 · BR-AI-007 → AC-AI-007, 009 |
| BR-FC-001 | AC-FC-001 · BR-FC-002 → AC-FC-002 · BR-FC-003 → AC-FC-003 · BR-FC-004 → AC-FC-004 |
| S4 (outcome) | AC-INT-001 |

> Fuera de alcance de pruebas en el MVP: límite diario de tokens (BR-AI-004, parte de tokens) y concurrencia de facturación. Ambos están documentados como deuda técnica.
