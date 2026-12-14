# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico.

## [Unreleased]
### Added
- Specs SDD 00–07, agentes con rol (`.claude/agents`), skills `sdd-workflow` y `spec-checklist`, plantilla de PR y AI Development Log.
- Monorepo pnpm, docker-compose (Postgres+pgvector, Redis, Mailpit, Keycloak opcional).
- `@cuadra/shared`: permisos, matriz de roles, `AI_TOOL_POLICY`, schemas Zod, cálculos monetarios.
- `@cuadra/db`: migraciones SQL con RLS (falla cerrada), triggers contables, funciones `SECURITY DEFINER` de autenticación, seed demo con plan de cuentas NIIF.
- CI en GitHub Actions con Postgres real.
- `bussiness-api`: login JWT + refresh rotativo, API keys acotadas, contexto multiempresa (`X-Company-Id`), RBAC por ruta, auditoría por canal, terceros, productos, módulos opcionales, OpenAPI 3.1 + Swagger UI.
- Inventario: entradas, salidas y ajustes con costo promedio ponderado y asiento automático; kardex y valorización.
- Ventas: pedidos → confirmación → facturación atómica (stock + factura + asientos + consecutivo sin huecos), cancelación y envío por correo.
- Contabilidad: asientos manuales en borrador, posteo numerado, reversa, cierre de periodos; balance de prueba, estado de resultados, estado de situación y cartera por edades.
- Dashboard de KPIs y resumen de ventas.
- `cuadra-mcp`: servidor MCP con 14 tools (9 de lectura, 5 de escritura con `destructiveHint`) y recursos `cuadra://me` y `cuadra://chart-of-accounts`; Streamable HTTP sin estado y stdio con API key. Sin acceso a la BD.
- `ai-orchestrator`: `/api/ai/chat` con SSE, RAG sobre pgvector con citas, tools filtradas por permisos vía MCP, acciones de escritura pendientes de confirmación humana, historial por usuario, límites por minuto (Redis o memoria) y tokens diarios por tenant. Proveedor OpenAI y proveedor fake determinista para CI.
- SSO OIDC (Authorization Code + PKCE) con Keycloak de desarrollo (`docker compose --profile sso up`, `scripts/keycloak-setup.sh`).
- `bussiness-frontend`: login local y SSO, selector de empresa, menú por permisos y módulos, dashboard, terceros, productos, inventario, ventas y facturas, contabilidad, reportes, administración (API keys, auditoría) y panel del asistente IA con streaming, citas y acciones confirmables.
- Guías de usuario VitePress por perfil y módulo (corpus del RAG).
- Edición de pedidos en borrador (BR-SALES-006, AC-SALES-007): `PATCH /api/v1/sales/orders/:id` reemplaza líneas y recalcula totales en el servidor; botón **Editar** y ruta `/ventas/pedidos/:id/editar` en el frontend. Confirmados, facturados y cancelados siguen siendo de solo lectura (#23).
- Spec SPEC-08 `docs/specs/08-voice-and-forecast.md` (Modo llamada en vivo y Predicciones operativas): reglas BR-AI-006, BR-AI-007, BR-FC-001..004; endpoints `/reports/forecast/{sales,stockout,cashflow}` y `/api/ai/voice/{session,tool-call,transcript}`; criterios AC-FC-001..004 y AC-AI-007..009; resultado de la verificación con OpenAI del 14-dic-2026 (issue `[SPEC-08]`, número TBD).

### Changed
- Presentación: cifras actualizadas a 151 pruebas y 12 PRs revisados (#25).

### Fixed
- Las fechas con hora de Postgres (`2026-12-14 14:20:19.68664+00`) se mostraban sin formatear: `parseTs` normaliza offset y fracción (#23).
- `parseTs` ya no confunde el día de una fecha pura (`2026-12-14`) con un offset; la auditoría de la edición de pedidos registra notas y detalle de líneas; test del 409 en pedidos facturados (revisión del PR #24).
- Prompt de sistema del asistente verificado con OpenAI real: las escrituras generan la tarjeta de confirmación, no se sustituyen reportes sin permiso y las búsquedas usan palabras clave.
- Datos de demo (`pnpm demo:data`), diagrama de arquitectura final, README completo, AI Development Log y presentación de 5 diapositivas con notas.
