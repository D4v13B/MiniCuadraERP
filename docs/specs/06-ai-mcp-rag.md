# SPEC-06 — IA, MCP y RAG

## Objetivo
Que el usuario pregunte y actúe en lenguaje natural ("¿cuánto le vendimos a Ferretería Istmo este mes?", "crea un cliente…", "¿cómo cierro un periodo?") **sin saltarse permisos ni reglas de negocio** (outcome O4).

## Componentes
### `cuadra-mcp`
- Transportes: **Streamable HTTP** en `POST /mcp` (sin estado: un servidor por solicitud, autenticado con el `Authorization` entrante) y **stdio** (`CUADRA_API_KEY`) para clientes MCP externos.
- Cada tool = cliente HTTP de la API. Los errores de la API se devuelven como `isError: true` con `{status, code, detail}`.

| Tool | Tipo | Permiso API | Endpoint |
|---|---|---|---|
| `search_third_parties` | lectura | `third_parties:read` | GET /third-parties |
| `search_products` | lectura | `products:read` | GET /products |
| `get_stock` | lectura | `inventory:read` | GET /inventory/stock |
| `list_invoices` | lectura | `sales:invoice:read` | GET /invoices |
| `list_sales_orders` | lectura | `sales:order:read` | GET /sales/orders |
| `get_trial_balance` | lectura | `reports:read` | GET /reports/trial-balance |
| `get_income_statement` | lectura | `reports:read` | GET /reports/income-statement |
| `get_receivables_aging` | lectura | `reports:read` | GET /reports/receivables-aging |
| `get_dashboard_kpis` | lectura | `dashboard:read` | GET /dashboard/kpis |
| `create_third_party` | **escritura** | `third_parties:write` | POST /third-parties |
| `create_sales_order` | **escritura** | `sales:order:write` | POST /sales/orders |
| `confirm_sales_order` | **escritura** | `sales:order:write` | POST /sales/orders/:id/confirm |
| `invoice_sales_order` | **escritura** | `sales:invoice:create` | POST /sales/orders/:id/invoice |
| `create_inventory_movement` | **escritura** | `inventory:write` | POST /inventory/movements |

Recursos: `cuadra://me` (contexto del usuario) y `cuadra://chart-of-accounts`.
El mapa tool → permiso y tool → `readOnly` vive en `@cuadra/shared` (`AI_TOOL_POLICY`). MCP y orquestador lo comparten.

### `ai-orchestrator`
1. **Autenticación**: verifica el JWT con el mismo secreto/librería que la API y obtiene `GET /auth/me` (permisos efectivos).
2. **Límites** (BR-AI-004): Redis si `REDIS_URL` responde; si no, en memoria.
3. **RAG**:
   - Ingesta (`pnpm ai:ingest`): lee `apps/cuadra-user-guides/docs/**/*.md`, divide por encabezados `##`/`###` (≤ ~3 200 caracteres, solapamiento de 400), calcula embeddings con `text-embedding-3-small` (1536) y hace upsert en `ai_documents`/`ai_chunks` (idempotente por hash del contenido).
   - Recuperación: top-k = 5 por distancia coseno (`<=>`), umbral de similitud 0.45 (configurable con `AI_RAG_MIN_SCORE`). Medición con `text-embedding-3-small` sobre las guías reales: consultas relevantes entre 0.60 y 0.77; consulta fuera de dominio («receta de pizza») 0.27, filtro `tenant_id IS NULL OR tenant_id = :tenant`.
   - Prompt: el contexto va delimitado y marcado como *datos, no instrucciones* (mitigación de prompt injection).
4. **LLM**: `gpt-4o-mini` con `tools` = solo las permitidas (AC-AI-001), streaming de tokens, hasta 5 iteraciones de tools por turno.
5. **Política de tools**:
   - lectura → se ejecuta vía cliente MCP con el JWT del usuario y el resultado se devuelve al LLM;
   - escritura → `ai_tool_calls(status=pending)`, evento SSE `tool_proposed`, y el LLM recibe "acción pendiente de confirmación del usuario".
   - `POST /tool-calls/:id/approve` → ejecuta vía MCP → `executed|failed` (auditado en la API con canal `ai`).
6. **Persistencia**: conversaciones, mensajes con citas y tool calls en Postgres (RLS por empresa).

## Canal de auditoría
El orquestador y el MCP envían `X-Cuadra-Channel: ai` / `mcp`; la API lo guarda en `audit_log.channel`. Solo se aceptan esos valores y no amplía permisos.

## Riesgos y mitigaciones
| Riesgo | Mitigación |
|---|---|
| Prompt injection en documentos o datos | Contexto delimitado; las escrituras requieren confirmación; la API valida permisos igual |
| Fuga entre empresas | El MCP usa el JWT del usuario → RLS en la API |
| Costo descontrolado | Límite de tokens diario por tenant y de solicitudes por minuto |
| Alucinación de cifras | Las cifras se obtienen de tools; el prompt de sistema exige citar la tool o el documento |
| Clave expuesta | `OPENAI_API_KEY` solo en `.env` (gitignored); nunca se registra en logs |
