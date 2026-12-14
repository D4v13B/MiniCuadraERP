# SPEC-02 — Reglas de negocio

> Formato: `ID · regla`. La verificación de cada regla es su `AC-*` en SPEC-05 (matriz de trazabilidad al final de ese documento). Toda regla se cumple en `bussiness-api`; ningún otro componente la reimplementa.

## Multi-tenant y contexto (TEN)
| ID | Regla | Verificación |
|---|---|---|
| BR-TEN-001 | Todo registro de negocio pertenece a un `tenant_id` y una `company_id`. | Columnas `NOT NULL` + RLS |
| BR-TEN-002 | Un usuario solo opera en las empresas en las que tiene un rol (`user_company_roles`). La empresa activa se indica con `X-Company-Id` (por defecto, la primera asignada). | AC-TEN-002 |
| BR-TEN-003 | Leer o escribir datos de otra empresa o de otro tenant es imposible aunque el código omita el filtro (RLS). | AC-TEN-001, AC-TEN-003 |
| BR-TEN-004 | Los módulos disponibles dependen del plan del tenant (`tenants.plan_modules`). Un módulo no contratado responde `403 module_not_in_plan`. | AC-TEN-004 |

## RBAC (RBAC)
| ID | Regla |
|---|---|
| BR-RBAC-001 | Los permisos tienen la forma `modulo:acción` o `modulo:recurso:acción` (no hay comodines: `accounting:*` en esta spec es abreviatura de la lista explícita en `permissions.ts`) y se agrupan en roles: `admin`, `contador`, `vendedor`, `cajero`, `operador`. |
| BR-RBAC-002 | Cada endpoint declara exactamente un permiso requerido. Si falta, responde `403 forbidden`. |
| BR-RBAC-003 | Una API key tiene un subconjunto de los permisos de su creador, limitado a una empresa. |

| Rol | Permisos clave |
|---|---|
| admin | todos |
| contador | lectura de operación + `accounting:*`, `reports:read`, `reports:sales`, `audit:read` |
| vendedor | `third_parties:*`, `products:read`, `inventory:read`, `sales:order:*`, `sales:invoice:*`, `reports:sales` |
| cajero | `third_parties:read`, `products:read`, `inventory:read`, `sales:order:read`, `sales:order:write`, `sales:invoice:*` |
| operador | `products:*`, `inventory:*` |
Todos los roles tienen `ai:use` y `dashboard:read`. La matriz exacta está en `packages/shared/src/permissions.ts`.

## Inventario (INV)
| ID | Regla |
|---|---|
| BR-INV-001 | Las existencias de un producto inventariable en una bodega **nunca** pueden quedar negativas. |
| BR-INV-002 | Los movimientos son inmutables; las correcciones se hacen con un ajuste. |
| BR-INV-003 | Las entradas recalculan el **costo promedio ponderado** del producto a nivel empresa: `(qty·avg + in_qty·in_cost) / (qty + in_qty)`, donde `qty` es la existencia total del producto en todas las bodegas de la empresa. |
| BR-INV-004 | Una entrada con costo genera el asiento `Dr Inventario / Cr Cuentas por pagar`; un ajuste genera `Inventario ↔ Ajustes de inventario` (gasto). |

## Ventas y facturación (SALES)
| ID | Regla |
|---|---|
| BR-SALES-001 | Estados del pedido: `draft → confirmed → invoiced`, o `cancelled` desde `draft`/`confirmed`. Un pedido facturado no se cancela. |
| BR-SALES-002 | Solo se factura un pedido `confirmed`. El número de factura es consecutivo y **sin huecos** por empresa (`<prefijo>-<000001>`): se obtiene con `SELECT … FOR UPDATE` sobre `companies` dentro de la transacción de facturación, así que un rollback no consume número. |
| BR-SALES-003 | Al facturar, en **una sola transacción**: se valida y descuenta el stock de la bodega del pedido, se registra el costo de venta al costo promedio, se crea la factura y se postean sus asientos. Si algo falla, no queda nada. |
| BR-SALES-004 | Impuesto por línea: ITBMS 7 % por defecto (configurable por producto: 0, 7, 10, 15 %). Montos redondeados a 2 decimales por línea. |
| BR-SALES-005 | Vencimiento = fecha de emisión + plazo del cliente (30 días por defecto); la cartera por edades usa esta fecha: tramos `current` (por vencer), `1-30`, `31-60`, `61-90` y `90+` días de vencida. |
| BR-SALES-006 | Solo un pedido `draft` es editable (cliente, bodega, notas y líneas). La edición **reemplaza** todas las líneas y el servidor recalcula los totales con las mismas reglas de BR-SALES-004; nunca se aceptan totales del cliente. Editar un pedido `confirmed`, `invoiced` o `cancelled` responde 409 `invalid_state`. El precio unitario guardado en cada línea se conserva al editar aunque el precio de lista haya cambiado; para tomar el precio vigente se debe cambiar el precio en la línea. Se audita con `before`/`after` (cliente, bodega, notas, total y detalle de líneas). |

## Contabilidad (ACC)
| ID | Regla |
|---|---|
| BR-ACC-001 | Todo asiento debe cuadrar: Σ débitos = Σ créditos > 0, y cada línea tiene débito o crédito (no ambos). |
| BR-ACC-002 | Un asiento `posted` es inmutable (trigger en BD). Se corrige con un asiento de reversa (`POST /accounting/journal-entries/:id/reverse`, que enlaza `reversal_of`). Solo se reversan asientos `manual`; los automáticos se corrigen desde su documento de origen. |
| BR-ACC-003 | No se postea en un periodo `closed`. |
| BR-ACC-004 | Asiento automático de factura: `Dr 1.1.03 CxC clientes (total) / Cr 4.1.01 Ingresos por ventas (subtotal) / Cr 2.1.04 ITBMS por pagar (impuesto)` y `Dr 5.1.01 Costo de ventas / Cr 1.1.05 Inventario` (costo). |
| BR-ACC-005 | Plan de cuentas **unificado**: todas las empresas del tenant usan los mismos códigos NIIF para PYMES (clases 1–5), lo que permite comparar entre empresas. Las cuentas con `system_role` (AR, REVENUE, TAX_PAYABLE, COGS, INVENTORY, AP, INV_ADJUST) alimentan los asientos automáticos. |
| BR-ACC-006 | Reportes por empresa: balance de prueba, estado de resultados y estado de situación financiera; solo incluyen asientos `posted`. |

## Auditoría (AUD)
| ID | Regla |
|---|---|
| BR-AUD-001 | Toda mutación registra en `audit_log`: actor, canal (`ui`, `api_key`, `mcp`, `ai`), acción, entidad, antes/después y `request_id`. Los canales `mcp`/`ai` solo se aceptan si la solicitud trae `X-Cuadra-Internal` con el `INTERNAL_SERVICE_TOKEN`; si no, el canal se deriva de la credencial (`ui` para JWT, `api_key` para API key). Un cliente MCP externo por stdio no posee el token interno, así que sus acciones se auditan como `api_key`, la credencial real usada; el canal `mcp` lo marca solo el servidor MCP desplegado junto a la API. |
| BR-AUD-002 | `audit_log` es *append-only*: el rol de aplicación no tiene `UPDATE` ni `DELETE`. |

## IA (AI)
| ID | Regla |
|---|---|
| BR-AI-001 | El asistente actúa con la identidad y los permisos del usuario. Solo se ofrecen al LLM las tools permitidas. |
| BR-AI-002 | Toda tool de escritura queda `pending` hasta que el usuario la confirma en la UI. |
| BR-AI-003 | Las respuestas basadas en documentación citan su fuente (documento y sección). |
| BR-AI-004 | Límites: N solicitudes por minuto por usuario y M tokens por día por tenant (configurables). |
| BR-AI-005 | El servidor MCP no accede a la base de datos; solo a la API REST. |
| BR-AI-006 | El modo llamada (voz) **nunca** ejecuta una tool de escritura: igual que en el chat (BR-AI-002), queda `ai_tool_calls(status=pending)`, la sesión recibe `{status: "pending_confirmation", toolCallId}` y la acción solo se ejecuta cuando el usuario la aprueba **en pantalla** con un clic. Una confirmación hablada ("sí, créalo") no aprueba nada. *Motivación:* el reconocimiento de voz puede equivocarse en nombres, cantidades o montos; la confirmación visual permite revisar los datos exactos. Módulo: IA (SPEC-08). |
| BR-AI-007 | Una sesión de voz: (a) dura como máximo **10 minutos** (`VOICE_MAX_SECONDS=600`); pasado ese tiempo el frontend cuelga y el servidor rechaza sus tool calls; (b) solo se crea con el permiso `ai:use` y expone únicamente las tools permitidas por los permisos del usuario (BR-AI-001); (c) la `OPENAI_API_KEY` solo existe en el servidor: el navegador recibe el SDP answer, nunca la clave ni un token reutilizable de larga duración; (d) cuenta para los límites de BR-AI-004 y su transcripción se guarda como conversación con canal `voice`. *Motivación:* controlar coste y exposición de la clave y mantener la paridad de permisos entre texto y voz. Módulo: IA (SPEC-08). |

## Predicciones (FC)
> Cálculos deterministas en `bussiness-api` (`services/forecast.ts`, funciones puras), filtrados por la empresa activa (RLS). Son **estimaciones**: la UI y el asistente lo indican siempre. Módulo: reportes (SPEC-08). *Motivación común:* outcome O3, decidir con datos reales sin consultas ad hoc.

| ID | Regla | Verificación |
|---|---|---|
| BR-FC-001 | **Ventas/demanda.** Serie diaria = Σ `subtotal` de facturas `issued` o `paid` (excluye `void`) por `issue_date`; con `productId`, Σ `quantity` de sus líneas. Días sin ventas cuentan como 0. Método: (1) regresión lineal por mínimos cuadrados `ŷ(t) = a + b·t`; (2) factor por día de la semana `f_d` = promedio de `y/ŷ` de ese día, normalizado para que el promedio de los 7 factores sea 1; (3) proyección `p(t) = max(0, ŷ(t)·f_d)`; (4) banda de confianza del **80 %**: `p ± 1,28·σ`, con σ = desviación estándar de los residuos `y − ŷ·f_d` del histórico, y el límite inferior acotado en 0. Horizonte `30`, `60` o `90` días (por defecto 30); otro valor responde `400 validation_error`. Ventana de historia e historia mínima: `TBD` (propuesta en SPEC-08). | AC-FC-001 |
| BR-FC-002 | **Quiebre de stock** (productos inventariables, stock total de la empresa en todas las bodegas). Consumo diario medio = Σ salidas (`stock_movements` tipo `out`) de los últimos **28 días** / 28. `diasCobertura = stock / consumo`; `fechaQuiebre = hoy + diasCobertura`. Cantidad sugerida `reponer = ⌈consumo · (14 d lead time + 7 d de seguridad) − stock⌉` si es > 0, si no 0. Estados: **crítico** si stock ≤ 0 o cobertura < 7 d; **atención** si cobertura < 21 d; **ok** en otro caso. Con consumo 0 y stock > 0: estado ok, sin `fechaQuiebre` ni cobertura. | AC-FC-002 |
| BR-FC-003 | **Cobranza esperada.** Toma las facturas con estado `issued` (pendientes de cobro). Las **por vencer** se agrupan en **8 semanas** consecutivas de 7 días desde hoy según `due_date`; las que vencen más allá se suman en `beyond`. Las **vencidas** (`due_date` < hoy) se reportan aparte por tramo. Monto esperado = `total × probabilidad`, con probabilidad según la antigüedad `max(0, hoy − due_date)` en días: **0–30 d → 0,90 · 31–60 d → 0,70 · 61–90 d → 0,50 · > 90 d → 0,25** (las por vencer tienen antigüedad 0 → 0,90). La tabla es fija y se devuelve en la respuesta. El resultado se etiqueta como **"estimado: no hay registro de pagos"** (`estimated: true`), porque el MVP no registra pagos parciales ni historial de cobro. | AC-FC-003 |
| BR-FC-004 | Los endpoints de predicción respetan empresa y permisos como cualquier reporte (BR-TEN-003, BR-RBAC-002): ventas `reports:sales`, quiebre `inventory:read`, cobranza `reports:read`; las tools MCP equivalentes usan los mismos permisos. | AC-FC-004 |
