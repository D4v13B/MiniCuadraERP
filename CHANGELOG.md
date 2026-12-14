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
