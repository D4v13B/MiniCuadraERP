# AI Development Log — CuadraERP (MiniCuadraERP)

Registro de cómo se usó IA generativa para construir el proyecto. Cada entrada refleja hechos reales de la sesión: qué se pidió, qué agente participó, qué se produjo y qué decidió el humano.

- **Director del proyecto (humano)**: define el outcome, la arquitectura de alto nivel, aprueba o rechaza planes y prioriza.
- **Herramienta**: Claude Code (modelo Claude Opus 5.5) actuando como orquestador de subagentes con rol (`.claude/agents/`).
- **LLM del producto**: OpenAI `gpt-4o-mini` + `text-embedding-3-small` (decisión del humano).

## Agentes y roles
| Agente | Rol | Fases |
|---|---|---|
| `spec-writer` | Specs, reglas y criterios de aceptación | Requerimientos, backlog |
| `backend-dev` | API, DB, RLS, motor contable | Desarrollo |
| `frontend-dev` | UI React | UX/UI, desarrollo |
| `ai-engineer` | MCP, RAG, orquestador | Desarrollo |
| `qa-tester` | Tests a partir de los AC, CI | Testing |
| `code-reviewer` | Revisión de PRs contra la spec | Code review |

## Convenciones de trazabilidad
- Commits del agente: `[agent:<rol>] tipo(alcance): mensaje` + `Co-Authored-By: Claude Opus 5.5`.
- Commits humanos: sin prefijo de agente.
- PRs: `Closes #<issue>` + IDs `BR-*`/`AC-*`; la revisión de `code-reviewer` queda como comentario del PR.
- Los merges los ejecuta el agente después de la revisión del `code-reviewer` y con la CI en verde (decisión del humano, sesión 1).

---

## Sesión 1 — 2026-12-14 · Descubrimiento, plan y specs

### 1.1 Descubrimiento (Plan mode)
- **Entrada humana**: documento de outcome de CuadraERP + diagrama de arquitectura de alto nivel (`docs/architecture/original.png`) + requisito de usar IA, MCP y RAG.
- **IA**: detectó que el directorio estaba vacío (proyecto nuevo) y formuló 4 preguntas de decisión.
- **Decisiones del humano**:
  | Pregunta | Decisión |
  |---|---|
  | Alcance | MVP vertical (módulos opcionales como *feature flags*) |
  | Proveedor LLM | OpenAI |
  | ORM | Drizzle |
  | Organización | Monorepo pnpm + Docker Compose |

### 1.2 Plan v1 → **rechazado por el humano**
- **Salida de la IA**: plan técnico (estructura del monorepo, capa de datos con RLS, API, MCP, orquestador, frontend y verificación).
- **Decisión humana**: ❌ *rechazado*. Motivo: no cubría los entregables del curso (repo con ramas, issues, PRs, commits identificables, specs, AI log, diagrama final, presentación) ni el enfoque **Spec Driven Development**.
- **Acción de la IA**: plan v2 con una matriz entregable → evidencia, flujo SDD, 6 agentes con rol, skills de soporte y manejo de secretos.

### 1.3 Plan v2 → aprobado
- **Preguntas y decisiones**:
  | Pregunta | Decisión humana |
  |---|---|
  | Visibilidad del repo | Público (`MiniCuadraERP`) |
  | Aprobación de PRs | El agente `code-reviewer` revisa y el agente hace merge |
  | Prioridad | Seguir el orden del plan (specs → código → presentación) |
- **Seguridad**: el humano entregó la `OPENAI_API_KEY`. La IA la guardó **solo** en `.env` (gitignored, permisos 600), dejó `.env.example` sin valores y recomendó rotarla después de la presentación.

### 1.4 Specs (agente `spec-writer`)
- **Producido**: `docs/specs/00`–`07` (outcome, arquitectura con 7 ADR, 30+ reglas `BR-*`, contrato REST/SSE, modelo de datos con ER Mermaid y patrón RLS, 20 criterios Gherkin `AC-*`, spec de IA/MCP/RAG y seguridad).
- **Decisión de alcance tomada por la IA y documentada**: SAML queda fuera del MVP (SPEC-07); el SSO corporativo se cubre con OIDC. Motivo: tiempo de entrega; los IdP corporativos más comunes exponen OIDC.
- **Ajuste de contexto**: impuesto ITBMS 7 % (Panamá) en lugar de IVA genérico.
