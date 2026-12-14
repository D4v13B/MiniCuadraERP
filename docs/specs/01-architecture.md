# SPEC-01 — Arquitectura

> Estado: **Aprobado** · Diagrama original: [`../architecture/original.png`](../architecture/original.png) · Diagrama final: `../architecture/final.md` (se publica en el PR de cierre)

## Principios
1. **Una sola capa de negocio**: `bussiness-api` es la única que aplica reglas, permisos y escribe en la base. El frontend, el MCP, el orquestador IA y los clientes externos la consumen.
2. **Defensa en profundidad multi-tenant**: el filtro por tenant/empresa se aplica en el repositorio **y** en PostgreSQL con Row Level Security.
3. **La IA no tiene privilegios propios**: el orquestador actúa con el JWT del usuario, a través del MCP y la API REST.
4. **Contratos compartidos**: los schemas Zod de `@cuadra/shared` definen entradas y salidas para la API, el frontend y el MCP.

## Componentes
| Componente | Tecnología | Puerto dev | Responsabilidad |
|---|---|---|---|
| `bussiness-frontend` | React 19 + Vite + TS + TanStack Query + Tailwind | 5173 | UI operativa, selector de empresa, panel asistente (SSE) |
| `cuadra-user-guides` | VitePress | 5174 | Guías por perfil; corpus del RAG |
| `bussiness-api` | Express 5 + TS + Zod + Drizzle | 4000 | Auth, RBAC, reglas de negocio, contabilidad, reportes, OpenAPI |
| `cuadra-mcp` | `@modelcontextprotocol/sdk` (Streamable HTTP + stdio) | 4200 | Expone tools/resources que llaman a la API REST |
| `ai-orchestrator` | Express 5 + OpenAI SDK | 4100 | `/api/ai/*`: chat SSE, RAG, política de tools, límites |
| PostgreSQL 16 + pgvector | — | 5433 | Datos con RLS, embeddings |
| Redis (opcional) | — | 6380 | Límites de uso de IA |
| Mailpit | SMTP | 1026 / UI 8026 | Correo de desarrollo |
| Keycloak (perfil `sso`) | OIDC | 8081 | IdP de prueba |

## Flujos principales
### Operación (UI)
`Usuario → frontend --HTTPS+JWT, X-Company-Id--> api → withTenantTx (SET LOCAL app.*) → PostgreSQL (RLS)`

### Asistente IA
```
frontend --SSE--> ai-orchestrator
   ├─ RAG: embedding(pregunta) → pgvector (ai_chunks, filtro tenant) → contexto + citas
   ├─ OpenAI chat (tools filtradas por permisos del usuario)
   ├─ tool lectura  → cliente MCP --JWT usuario--> cuadra-mcp --REST--> api
   └─ tool escritura → ai_tool_calls(pending) → UI confirma → approve → MCP → api
```

### Integración externa
`Cliente → api (X-API-Key)` o `Claude Desktop/otro cliente MCP → cuadra-mcp (stdio, CUADRA_API_KEY) → api`

## Decisiones (ADR resumidos)
| ADR | Decisión | Motivo |
|---|---|---|
| ADR-01 | Monorepo pnpm | Compartir schemas Zod y versionar en un solo PR |
| ADR-02 | Drizzle + migraciones SQL escritas a mano | RLS, funciones `SECURITY DEFINER` y pgvector se expresan mejor en SQL |
| ADR-03 | RLS por `app.tenant_id` + `app.company_id` vía `set_config(..., true)` por transacción | Aislamiento garantizado aunque un repositorio olvide un filtro |
| ADR-04 | Orquestador IA separado de la API | Escala, límites y dependencias de LLM aislados del núcleo transaccional |
| ADR-05 | MCP sin acceso a la DB | Garantiza "mismos permisos" (outcome O4) |
| ADR-06 | Escrituras de IA con confirmación humana | Evita acciones irreversibles por alucinación o prompt injection |
| ADR-07 | OpenAI (`gpt-4o-mini`, `text-embedding-3-small`) detrás de una interfaz `LlmProvider` | Costo bajo y posibilidad de cambiar de proveedor |
