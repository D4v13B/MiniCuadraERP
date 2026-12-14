# SPEC-08 — Modo llamada en vivo y Predicciones operativas

> Estado: **Borrador para revisión** · Dueño: Director del proyecto (humano) · Redactado con: `spec-writer` · Fecha: 14-dic-2026
> Ramas: `feat/08-forecast` (Predicciones) y `feat/08-voice` (Modo llamada), dos PRs para aislar riesgos. Issue: `[SPEC-08]` (número `TBD` al crearlo).

## Objetivo
Dos capacidades nuevas, ambas dentro del outcome aprobado (SPEC-00):

| Capacidad | Outcome | Qué aporta |
|---|---|---|
| **Predicciones operativas** | O3 *Decidir con datos reales* | Proyección de ventas/demanda, riesgo de quiebre de stock y cobranza esperada por semana, calculadas a partir de los datos reales de la empresa y filtradas por empresa y permisos |
| **Modo llamada en vivo** | O4 *Asistencia inteligente* | Conversar por voz con el asistente ("¿cuánto voy a vender el próximo mes?") con **los mismos permisos y la misma política de tools** que el chat de texto |
| Ambas | S2, S4 | Respetan tenant, empresa y permisos; reutilizan la misma capa de negocio (API → MCP → orquestador) |

No se amplía el alcance del MVP: no hay registro de pagos ni compras (SPEC-00, *Fuera de alcance*), por eso la cobranza es un **estimado** basado en vencimientos (BR-FC-003).

## Arquitectura

### Modo llamada
```
Navegador ──SDP offer──▶ ai-orchestrator POST /api/ai/voice/session ──▶ OpenAI POST /v1/live/sessions
   ▲  WebRTC audio + data channel (directo a OpenAI)          (API key solo en servidor; tools filtradas por permisos)
   │
   └─ function_call (response.output_item.done) ─▶ POST /api/ai/voice/tool-call ─▶ política + MCP (lectura)
                                                                                  └▶ escritura = propuesta pendiente (tarjeta de confirmación)
```
- La `OPENAI_API_KEY` **nunca** llega al navegador: el orquestador crea la sesión y devuelve solo el SDP answer (BR-AI-007).
- El audio va por WebRTC directo a OpenAI; no se necesita WebSocket propio ni `ws: true` en Vite.
- Las tools se ejecutan **en el servidor** con la misma política del chat: `allowedTools`/`isWriteTool` (`packages/shared/src/ai-policy.ts`), MCP con el JWT del usuario, validación AJV y fila `ai_tool_calls` `pending` para escrituras (BR-AI-001, BR-AI-002, BR-AI-006).
- Modelos: voz con **GPT-Live** (`gpt-live-1.1`), con delegación del razonamiento a la Responses API usando **GPT-6.3 Astra** (`gpt-6.3-astra`) — ver *Verificación con OpenAI*.

### Predicciones
```
bussiness-frontend (Reportes › Predicciones, tarjeta del Dashboard)
        │ GET /api/v1/reports/forecast/{sales|stockout|cashflow}
        ▼
bussiness-api  modules/forecast.ts  ──tx(req)──▶ Postgres (RLS por empresa)
        │            └─ services/forecast.ts  (funciones puras, sin BD, testeables)
        ▲
cuadra-mcp  get_sales_forecast · get_stockout_forecast · get_cashflow_forecast ◀── ai-orchestrator (chat y voz)
```
- Las predicciones son **deterministas** (sin LLM): el cálculo vive en `bussiness-api` (regla de SPEC-02: ninguna otra capa reimplementa reglas). La IA solo las consulta por MCP y las explica.

## Componentes

| Componente | Cambio |
|---|---|
| `bussiness-api` | `src/services/forecast.ts` (funciones puras de BR-FC-001..003) y `src/modules/forecast.ts` (3 rutas con `defineRoute(... tx(req, ...))`, registrado en `app.ts`). |
| `@cuadra/shared` | `ForecastQuery` (Zod) en `schemas.ts`; 3 entradas nuevas en `AI_TOOL_POLICY`. |
| `cuadra-mcp` | 3 tools de lectura (tabla de abajo). |
| `ai-orchestrator` | `src/voice.ts` (`createVoiceSession`, `executeVoiceToolCall`, interfaz `VoiceProvider` con implementación `Fake` para tests); helper `runToolCall` compartido por chat y voz (evita duplicar AJV, MCP y propuesta pendiente); 3 rutas `/voice/*`; variables de entorno nuevas; regla nueva del prompt: "las predicciones son estimaciones; menciona la banda de confianza". |
| `bussiness-frontend` | `pages/ForecastPage.tsx` (pestañas Ventas, Stock, Cobranza) en la ruta `reportes/predicciones`; tarjeta "Alertas de predicción" en el Dashboard; `assistant/useVoiceCall.ts` y `VoiceCallView.tsx` (botón **Llamar**, orbe, cronómetro, silenciar/colgar, transcripción en vivo; las escrituras reutilizan la tarjeta de confirmación existente). Flag `VITE_VOICE_ENABLED`. |
| Datos demo | `scripts/demo-data.ts` amplía la historia a ~180 días (tendencia creciente, estacionalidad semanal, ruido con semilla fija, reposiciones), un producto que se agota en ~5 días y facturas vencidas. |
| Modelo de datos | `ai_conversations` necesita distinguir el canal (`chat` / `voice`) para historial y auditoría. Requiere migración: columna `channel text NOT NULL DEFAULT 'chat'`. Se actualizará SPEC-04 en el PR de voz. |

### Variables de entorno (`ai-orchestrator`)
| Variable | Valor por defecto | Uso |
|---|---|---|
| `AI_CHAT_MODEL` | `gpt-6.3-astra` | Modelo del chat de texto (antes `gpt-4o-mini`, SPEC-06) |
| `VOICE_PROVIDER` | `live` | `live` (GPT-Live, `/v1/live/sessions`) o `realtime` (Plan B, `gpt-realtime-2.1`, `/v1/realtime/calls`) |
| `VOICE_MODEL` | `gpt-live-1.1` | Modelo de voz |
| `VOICE_DELEGATE_MODEL` | `gpt-6.3-astra` | Modelo de la delegación `delegation.responses.model` (Plan B: otro modelo que acepte la delegación) |
| `VOICE_NAME` | `luciernaga` | Voz en español de México |
| `VOICE_MAX_SECONDS` | `600` | Duración máxima de la sesión (BR-AI-007) |

## Endpoints
Detalle de contrato en SPEC-03.

| Servicio | Método y ruta | Permiso | Regla |
|---|---|---|---|
| `bussiness-api` | `GET /reports/forecast/sales?horizon=&productId=` | `reports:sales` | BR-FC-001 |
| `bussiness-api` | `GET /reports/forecast/stockout` | `inventory:read` | BR-FC-002 |
| `bussiness-api` | `GET /reports/forecast/cashflow` | `reports:read` | BR-FC-003 |
| `ai-orchestrator` | `POST /api/ai/voice/session` | `ai:use` | BR-AI-007, BR-AI-004 |
| `ai-orchestrator` | `POST /api/ai/voice/tool-call` | `ai:use` | BR-AI-001, BR-AI-006 |
| `ai-orchestrator` | `POST /api/ai/voice/transcript` | `ai:use` | BR-AI-007 (historial y auditoría de la conversación, SPEC-06 *Persistencia*) |

## Tools MCP nuevas
| Tool | Tipo | Permiso API | Endpoint |
|---|---|---|---|
| `get_sales_forecast` | lectura | `reports:sales` | GET /reports/forecast/sales |
| `get_stockout_forecast` | lectura | `inventory:read` | GET /reports/forecast/stockout |
| `get_cashflow_forecast` | lectura | `reports:read` | GET /reports/forecast/cashflow |

Entradas: `get_sales_forecast {horizon?: 30|60|90, productId?: uuid}`; las otras dos no reciben argumentos. Se agregan a `AI_TOOL_POLICY` con `readOnly: true`. Con estas, el catálogo MCP pasa de 14 a 17 tools (12 de lectura, 5 de escritura). En voz se exponen como *function tools* de la sesión, generadas desde `allowedTools(permisos)` con los JSON Schemas del catálogo MCP.

## Reglas de voz (instrucciones de la sesión)
Las instrucciones de la sesión = `systemPrompt(ai)` del chat + reglas de voz: frases cortas, cifras redondeadas, montos leídos en palabras, y para cualquier escritura decir que la acción quedó **en pantalla para confirmar** (BR-AI-006).

## Límites
| Límite | Valor | Regla |
|---|---|---|
| Duración de una sesión de voz | 10 min (`VOICE_MAX_SECONDS=600`); el frontend cuelga al llegar y el servidor rechaza tool calls de sesiones vencidas | BR-AI-007 |
| Solicitudes por minuto | Las rutas `/voice/*` comparten el límite por usuario del chat | BR-AI-004 |
| Cuota diaria | `POST /voice/session` verifica la cuota de `ai_usage` del tenant antes de crear la sesión; los minutos se suman a `ai_usage.tokens` a razón de 1 min = N tokens (**N = `TBD`**, lo fija el director) | BR-AI-004 |
| Resultado de tool por voz | Truncado a 6 000 caracteres | — |
| Horizonte de ventas | 30, 60 o 90 días | BR-FC-001 |
| Costes de referencia | GPT-Live USD 0,05 por minuto activo + backend Astra USD 8 / 40 por 1M tokens (entrada / salida) | — |

## Riesgos y mitigaciones
| Riesgo | Mitigación |
|---|---|
| La delegación a `gpt-6.3-astra` no funciona en una llamada real (ver verificación) | `VOICE_DELEGATE_MODEL` configurable; `VOICE_PROVIDER=realtime` con `gpt-realtime-2.1` y las mismas tools; Astra se mantiene en el chat de texto |
| La voz falla el día de la demo | `VITE_VOICE_ENABLED=false` oculta el botón; Predicciones no depende de servicios externos y se entrega primero |
| Exposición de la API key | La sesión se crea en el servidor; al navegador solo llega el SDP answer (AC-AI-007) |
| Escritura por voz mal entendida | Ninguna escritura se ejecuta por voz: queda `pending` y se confirma con un clic (BR-AI-006, AC-AI-008) |
| Coste descontrolado | Sesión ≤ 10 min, cuota diaria y límite por minuto (BR-AI-004, BR-AI-007) |
| Predicciones poco creíbles por falta de histórico (la demo original tenía 14 días) | Datos demo de ~180 días; banda de confianza visible; la IA debe mencionar que son estimaciones |
| Cobranza tomada como dato real | Etiqueta "estimado: no hay registro de pagos" en la UI y en la respuesta (`estimated: true`) |
| Fuga entre empresas | Endpoints dentro de `tx(req)` con RLS; tools por MCP con el JWT del usuario (AC-FC-004) |
| Prompt injection por audio | Mismas defensas que el chat: tools filtradas, escrituras confirmadas, la API valida permisos |

## Verificación con OpenAI (14-dic-2026)
Hechos medidos hoy con la `OPENAI_API_KEY` del proyecto, mediante un script fuera del repositorio:

| # | Prueba | Resultado |
|---|---|---|
| V1 | `GET /v1/models` | Lista `gpt-6.3-astra`, `gpt-live-1.1` y `gpt-realtime-2.1`. |
| V2 | Chat Completions con `gpt-6.3-astra` | **Rechaza `max_tokens`** (exige `max_completion_tokens`) y **rechaza `temperature` distinto de 1**. → `llm.ts` debe enviar `max_completion_tokens` y omitir `temperature` con este modelo. |
| V3 | Responses API con `gpt-6.3-astra` y una function tool | Devuelve `function_call` correctamente. |
| V4 | `POST /v1/live/sessions` con `delegation.responses.model = "gpt-6.3-astra"` y un SDP de prueba | Respondió **201 con SDP answer**. |
| V5 | La misma petición con `delegation.responses.model = "bogus-model"` (modelo inexistente) | **También respondió 201**: la creación de la sesión **no valida** el modelo delegado. |

**Conclusión:** V4 no prueba que la delegación a Astra funcione. La delegación a `gpt-6.3-astra` queda **pendiente de confirmar en una llamada real desde el navegador** (paso 5 de la verificación de punta a punta del plan: pregunta por voz que dispare una tool). Hasta entonces rige el Plan B como contingencia:
- `VOICE_DELEGATE_MODEL` configurable (otro modelo que sí atienda la delegación);
- `VOICE_PROVIDER=live|realtime`; con `realtime` se usa `gpt-realtime-2.1` (`POST /v1/realtime/calls`) con las mismas tools.

El resultado de la llamada real se anotará en `docs/ai-log/AI_DEVELOPMENT_LOG.md` (solo hechos medidos) y en esta sección.

## Pendientes (`TBD`)
| Tema | Pregunta para el director |
|---|---|
| Conversión minutos → tokens | ¿Valor de N en 1 min de voz = N tokens de `ai_usage`? |
| Historia mínima para proyectar | Propuesta: con menos de 14 días con ventas, `GET /reports/forecast/sales` responde `insufficientData: true` y sin proyección. ¿Se aprueba? |
| Ventana de historia | Propuesta: últimos 180 días. ¿Se aprueba? |
| Delegación a Astra | Confirmar tras la llamada real (ver verificación). |
