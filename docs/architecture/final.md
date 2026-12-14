# Arquitectura final (implementada)

> Original: [`original.png`](original.png). Este diagrama refleja lo que **está construido** en el repositorio.

```mermaid
flowchart TB
  subgraph U[Usuarios]
    POS[Ventas / POS / Operaciones]
    ADM[Administrador / Contador]
    EXT[Cliente MCP externo<br/>p. ej. Claude Desktop]
  end

  subgraph ID[Identidad]
    KC[Keycloak · OIDC<br/>Code + PKCE]
  end

  subgraph PRES[Capa de presentación]
    FE[bussiness-frontend<br/>React 19 + Vite + TS<br/>:5173]
    UG[cuadra-user-guides<br/>VitePress :5174]
  end

  subgraph APP[Capa de aplicación]
    AI[ai-orchestrator /api/ai/*<br/>RAG + política de tools<br/>límites · :4100]
    MCP[cuadra-mcp<br/>Streamable HTTP :4200 · stdio]
    API[bussiness-api<br/>Express 5 + TS + Zod + Drizzle<br/>única capa de negocio · :4000]
    SH[[@cuadra/shared<br/>schemas Zod · permisos · AI_TOOL_POLICY]]
  end

  subgraph EXTS[Servicios externos]
    LLM[OpenAI<br/>gpt-4o-mini · text-embedding-3-small]
    SMTP[SMTP<br/>Mailpit en dev]
  end

  subgraph DATA[Capa de datos]
    PG[(PostgreSQL 16 + pgvector<br/>RLS por tenant/empresa<br/>triggers contables)]
    RD[(Redis opcional<br/>rate limit IA)]
  end

  POS --> FE
  ADM --> FE
  ADM -. consulta .-> UG
  FE -- "HTTPS + JWT · X-Company-Id" --> API
  FE -- "SSE chat" --> AI
  FE -. "redirect SSO" .-> API
  API -- "OIDC" --> KC
  AI -- "JWT del usuario + canal ai" --> MCP
  EXT -- "stdio · API key" --> MCP
  MCP -- "REST, mismos permisos" --> API
  AI -- "verifica JWT · /auth/me" --> API
  AI -- "chat + embeddings" --> LLM
  AI -- "RAG · conversaciones · uso" --> PG
  AI -. "límites" .-> RD
  UG -. "pnpm ai:ingest" .-> PG
  API -- "withTenantTx (SET LOCAL app.*)" --> PG
  API --> SMTP
  SH -.- API
  SH -.- MCP
  SH -.- AI
```

## Cambios respecto al diagrama original

| # | Original | Final | Motivo |
|---|---|---|---|
| 1 | OIDC / SAML | **OIDC** con Keycloak de desarrollo; SAML fuera del MVP | Tiempo de entrega; los IdP corporativos comunes (Entra ID, Okta, Keycloak) exponen OIDC (SPEC-07) |
| 2 | MCP solo para el orquestador | MCP con **dos transportes**: HTTP para el orquestador y stdio para clientes externos con API key | Cumplir O5: el consumo programático usa los mismos permisos |
| 3 | — | **Canal de auditoría** firmado con `INTERNAL_SERVICE_TOKEN` (ui · api_key · mcp · ai) | Trazabilidad por canal sin que un cliente pueda falsearla (BR-AUD-001) |
| 4 | Guías solo de consulta | Las guías son además el **corpus del RAG** (`pnpm ai:ingest`) | Una sola fuente de documentación |
| 5 | Orquestador → Postgres | pgvector (HNSW) + conversaciones + `ai_tool_calls` + `ai_usage`, todo con RLS por usuario | Aislamiento también en la IA |
| 6 | Redis límites IA | Redis **opcional** con respaldo en memoria | La demo funciona sin Redis |
| 7 | — | Paquete compartido `@cuadra/shared` | Una sola fuente de verdad para schemas, permisos y política de tools |
| 8 | Cliente portal opcional | No implementado en el MVP | Se cubre la integración externa con API keys y MCP |
| 9 | Servidor SMTP | Mailpit en desarrollo (envío de facturas) | Demo sin enviar correos reales |

## Garantías de seguridad (defensa en profundidad)
1. **Base de datos**: RLS de falla cerrada; rol `cuadra_app` sin `BYPASSRLS`; `audit_log` y `stock_movements` *append-only*; triggers que impiden descuadrar o alterar asientos posteados.
2. **API**: `defineRoute` obliga a declarar el permiso; Zod en todas las entradas; contexto de empresa validado contra `user_company_roles`.
3. **MCP**: sin acceso a la BD; reenvía la credencial del usuario.
4. **IA**: tools filtradas por permisos; las escrituras requieren confirmación humana; argumentos validados (Ajv); contexto RAG neutralizado; presupuesto de tokens.
