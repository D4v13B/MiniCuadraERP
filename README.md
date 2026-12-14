# MiniCuadraERP

ERP SaaS **multi-tenant** para PYMES (MVP de **CuadraERP**): terceros, productos, inventario, ventas → facturación, contabilidad NIIF multiempresa y reportes, con un **asistente IA** que usa **RAG** sobre la documentación y actúa vía **MCP** con los mismos permisos que el usuario.

Proyecto final de *Tópicos Especiales II* (UTP · FISC), construido con **Spec Driven Development** y **agentes de IA con rol**.

## Contenido
- [Arquitectura](#arquitectura) · [Inicio rápido](#inicio-rápido) · [Demo](#guion-de-demo) · [Pruebas](#pruebas) · [Entregables](#entregables) · [Limitaciones](#limitaciones-conocidas)

## Arquitectura
| Componente | Tecnología | Puerto |
|---|---|---|
| `apps/bussiness-frontend` | React 19 + Vite + TS + TanStack Query + Tailwind | 5173 |
| `apps/cuadra-user-guides` | VitePress (guías + corpus RAG) | 5174 |
| `apps/bussiness-api` | Express 5 + TypeScript + Zod + Drizzle (única capa de negocio) | 4000 |
| `apps/cuadra-mcp` | Model Context Protocol (Streamable HTTP + stdio) | 4200 |
| `apps/ai-orchestrator` | `/api/ai/*`: chat SSE, RAG con pgvector, política de tools, límites | 4100 |
| `packages/db` | Migraciones SQL, RLS, Drizzle, seed | — |
| `packages/shared` | Schemas Zod, permisos, `AI_TOOL_POLICY` | — |
| PostgreSQL 16 + pgvector · Redis · Mailpit · Keycloak | Docker Compose | 5433 · 6380 · 8026 · 8081 |

- Diagrama original: [`docs/architecture/original.png`](docs/architecture/original.png)
- Diagrama final y cambios: [`docs/architecture/final.md`](docs/architecture/final.md)
- Modelo de datos (ER): [`docs/specs/04-data-model.md`](docs/specs/04-data-model.md)

## Inicio rápido
Requisitos: Node 22+, pnpm 10, Docker.

```bash
pnpm install
pnpm setup:env                      # crea .env con secretos aleatorios de desarrollo
# opcional: agregue OPENAI_API_KEY=sk-... en .env (sin clave se usa el proveedor IA "fake")
docker compose up -d postgres redis mailpit
pnpm db:migrate && pnpm db:seed
pnpm ai:ingest                      # indexa las guías para el RAG
pnpm dev                            # API, MCP, orquestador IA, frontend y guías
```

Abra http://localhost:5173. Usuarios del seed (contraseña `Demo123!`):

| Usuario | Rol | Empresas |
|---|---|---|
| `admin@demo.pa` | admin | Cuadra Panamá S.A. y Cuadra Servicios S.A. |
| `contador@demo.pa` | contador | ambas |
| `vendedor@demo.pa` | vendedor | Cuadra Panamá |
| `cajero@demo.pa` | cajero | Cuadra Panamá |
| `operador@demo.pa` | operador | Cuadra Panamá |
| `vendedor.b@demo.pa` | vendedor | Cuadra Servicios |

Otras URLs: API docs http://localhost:4000/docs · correos http://localhost:8026 · guías http://localhost:5174.

**SSO (opcional):** `docker compose --profile sso up -d keycloak && ./scripts/keycloak-setup.sh`, y luego el botón *Ingresar con SSO* (la contraseña está en `KEYCLOAK_DEMO_PASSWORD` de `.env`).

**MCP desde Claude Desktop:** cree una API key en *Administración* y configure:
```json
{ "mcpServers": { "cuadra": { "command": "pnpm", "args": ["--dir", "/ruta/MiniCuadraERP", "--filter", "@cuadra/mcp", "stdio"], "env": { "CUADRA_API_KEY": "ck_..." } } } }
```

## Guion de demo
1. `pnpm db:reset && pnpm demo:data && pnpm ai:ingest`. Como `vendedor@demo.pa`: pedido confirmado de *Clínica San Fernando* → **Facturar** (FA-A-000015, stock descontado).
2. `contador@demo.pa`: Libro diario → asiento de la factura (CxC / Ingresos / ITBMS y Costo / Inventario) → Balance de prueba cuadrado.
3. Asistente: *«¿Cómo cierro el mes?»* → respuesta con citas de las guías (RAG).
4. Asistente: *«¿Cuánto vendimos este mes?»* → usa la tool `get_dashboard_kpis` vía MCP.
5. Asistente (vendedor): *«Dame el balance de prueba»* → no tiene permiso, la IA tampoco.
6. Asistente: *«Crea el cliente Panadería La Espiga»* → tarjeta **Confirmar / Rechazar** → Auditoría muestra el canal `ai`.

## Pruebas
```bash
pnpm test        # unitarias + integración contra Postgres real (CI en GitHub Actions)
```
| Paquete | Qué cubre |
|---|---|
| `packages/shared` | Matriz de roles, política de tools, ITBMS y costo promedio |
| `packages/db` | RLS (falla cerrada, entre empresas y tenants), append-only, triggers contables |
| `apps/bussiness-api` | Auth, multi-tenant, RBAC, API keys, auditoría, inventario, ventas, contabilidad, reportes, correo, OIDC, concurrencia |
| `apps/cuadra-mcp` | Permisos vía MCP, paridad JWT/API key/MCP, canal no falsificable, aislamiento |
| `apps/ai-orchestrator` | RAG con citas, confirmación de escrituras, permisos, aislamiento por usuario, límites |
| `apps/bussiness-frontend` | Formato de moneda, totales con ITBMS, parser SSE, menú por permisos |

Cada criterio de aceptación `AC-*` de [`docs/specs/05-acceptance-criteria.md`](docs/specs/05-acceptance-criteria.md) tiene un test con su ID: `grep -rn "AC-SALES-002" apps packages`.

## Entregables
| Entregable | Dónde |
|---|---|
| Repositorio con branches | Una rama por spec (`feat/…`, `docs/…`), merge squash vía PR |
| Issues | [Issues](https://github.com/D4v13B/MiniCuadraERP/issues) (uno por spec, más deuda técnica #13) |
| Commits identificables | `[agent:<rol>]` + `Co-Authored-By: Claude` para agentes; los commits humanos no llevan prefijo |
| PRs | [Pull requests](https://github.com/D4v13B/MiniCuadraERP/pulls?q=is%3Apr) con revisión del agente `code-reviewer` |
| Pruebas unitarias y automatizadas | Vitest + CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) |
| Historial de cambios | [`CHANGELOG.md`](CHANGELOG.md) |
| Modelo de datos | [`docs/specs/04-data-model.md`](docs/specs/04-data-model.md) |
| Diagrama de arquitectura (original y final) | [`docs/architecture`](docs/architecture) |
| AI Development Log | [`docs/ai-log/AI_DEVELOPMENT_LOG.md`](docs/ai-log/AI_DEVELOPMENT_LOG.md) |
| Specs | [`docs/specs`](docs/specs/README.md): outcome, arquitectura, reglas, API, datos, AC, IA/MCP/RAG, seguridad |
| Presentación | [`docs/presentation/CuadraERP.pptx`](docs/presentation/CuadraERP.pptx) (5 diapositivas con notas) |

### Agentes con rol (`.claude/agents`)
`spec-writer` · `backend-dev` · `frontend-dev` · `ai-engineer` · `qa-tester` · `code-reviewer`. El flujo está en la skill [`sdd-workflow`](.claude/skills/sdd-workflow/SKILL.md).

## Limitaciones conocidas
- SAML, compras con órdenes de compra, POS offline, facturación electrónica DGI y consolidación entre empresas están fuera del MVP.
- Los módulos *restaurante*, *proyectos* y *cooperativo* son *feature flags* del plan (responden 501).
- La deuda técnica de las revisiones está registrada en el issue #13.
- La key de OpenAI usada en desarrollo debe rotarse después de la presentación.
