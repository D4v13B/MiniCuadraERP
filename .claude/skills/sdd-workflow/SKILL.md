---
name: sdd-workflow
description: Flujo Spec Driven Development de CuadraERP — spec → issue → rama → tests → implementación → PR → review → merge → CHANGELOG + AI log. Úsalo al iniciar cualquier feature.
---
# Flujo SDD de CuadraERP

1. **Spec**: confirma que la feature existe en `docs/specs/` con IDs (`BR-*`, `AC-*`). Si no, invoca a `spec-writer`.
2. **Issue**: `gh issue create --title "[SPEC-NN] ..." --body "<IDs, alcance, AC>" --label spec`.
3. **Rama**: `git switch -c feat/NN-slug` desde `main` actualizado.
4. **Tests primero**: `qa-tester` escribe tests nombrados con el ID del AC.
5. **Implementación**: el agente del rol correspondiente (`backend-dev`, `frontend-dev`, `ai-engineer`).
6. **Commits** (Conventional Commits + rol):
   `[agent:<rol>] feat(<alcance>): <mensaje>` + trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
   Los commits humanos no llevan prefijo de agente.
7. **PR**: `gh pr create` con plantilla (`.github/pull_request_template.md`), `Closes #n`.
8. **Review**: `code-reviewer` publica su revisión como comentario; si `REQUEST_CHANGES`, se corrige en la misma rama.
9. **Merge**: `gh pr merge --squash --delete-branch` con CI en verde.
10. **Cierre**: entrada en `CHANGELOG.md` y en `docs/ai-log/AI_DEVELOPMENT_LOG.md` (hechos reales: prompt, agente, resultado, decisión).
