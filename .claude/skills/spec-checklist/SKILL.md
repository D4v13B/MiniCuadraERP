---
name: spec-checklist
description: Checklist para validar que una spec de CuadraERP está lista para implementarse (Definition of Ready).
---
# Definition of Ready de una spec

- [ ] Enlaza el outcome que atiende (`00-outcome.md`, punto 1–5).
- [ ] Reglas de negocio con ID `BR-<MOD>-NNN`, redactadas como invariantes verificables.
- [ ] Endpoints listados (método, ruta, permiso requerido, schema de entrada/salida).
- [ ] Impacto en el modelo de datos (tablas, columnas, políticas RLS).
- [ ] Criterios de aceptación en Gherkin con ID `AC-<MOD>-NNN`.
- [ ] Consideraciones de seguridad: aislamiento tenant/empresa, permisos, auditoría.
- [ ] Si toca IA: qué tools expone, si requieren confirmación y qué permiso las habilita.
