# SPEC-00 — Outcome

> Estado: **Aprobado** · Dueño: Director del proyecto (humano) · Redactado con: `spec-writer`

## Contexto
Las PYMES y organizaciones con varias razones sociales suelen operar con hojas de cálculo, sistemas aislados (ventas, inventario, contabilidad, caja) y procesos manuales. Eso genera datos duplicados, demoras al cerrar periodos, poca visibilidad en tiempo real y riesgo al cumplir normas contables (NIIF/NIC).

## Problema
El usuario (administrador, contador, vendedor, cajero u operador) necesita **un solo lugar** para ejecutar el ciclo operativo y financiero de su negocio, con **seguridad por rol**, **aislamiento por empresa/sucursal** en un entorno multi-tenant y **trazabilidad** de lo que ocurre, sin depender de integraciones frágiles ni de consultas ad hoc a la base de datos.

## Outcome
Entregar **CuadraERP** (MVP: *MiniCuadraERP*), una plataforma SaaS integrada que permita:

| # | Outcome | Alcance MVP | Specs |
|---|---------|-------------|-------|
| O1 | Operar el día a día | Terceros, productos, inventario, pedidos → factura. Módulos opcionales (restaurante, proyectos, cooperativo) como *feature flags* del plan | 02, 03 |
| O2 | Contabilizar con confianza | Asientos automáticos y manuales, plan de cuentas NIIF unificado, multiempresa, reportes financieros por empresa | 02, 04 |
| O3 | Decidir con datos reales | Dashboard KPIs y reportes (ventas, inventario, cartera, contabilidad) filtrados por empresa | 03 |
| O4 | Asistencia inteligente | Asistente IA con RAG + MCP que usa **los mismos permisos** que la API | 06 |
| O5 | Integración | Login local + OIDC, API REST con JWT o API keys, OpenAPI | 03, 07 |

## Personas
| Perfil | Antes (dolor) | Después (outcome) |
|---|---|---|
| Dueño / GM | Información fragmentada y tardía | Dashboard consolidado y KPIs por empresa |
| Contador | Cierres manuales y reconciliaciones | Contabilidad integrada, NIIF/multiempresa, auditoría |
| Ventas / POS | Stock y precios desactualizados | Ciclo venta–factura–inventario en un flujo |
| TI / Admin | Muchos sistemas y credenciales | Un tenant, RBAC, SSO y API documentada |

## Definición de éxito (medible)
| ID | Criterio | Cómo se verifica |
|---|---|---|
| S1 | Venta, factura, movimiento de inventario y asiento se completan **sin salir del ERP** | `AC-SALES-*`, `AC-INV-*`, `AC-ACC-*` |
| S2 | Los datos respetan **tenant, empresa y permisos** en API y UI | `AC-TEN-*`, `AC-RBAC-*` (incluye prueba directa de RLS) |
| S3 | Contabilidad y reportes **consistentes y trazables** | Balance de prueba cuadra; `audit_log` registra cada mutación |
| S4 | Integraciones (API key, MCP, IA) **reutilizan la misma capa de negocio** | `AC-AI-*` y prueba de paridad JWT/API key/MCP |

## Fuera de alcance (MVP)
Facturación electrónica ante la DGI, nómina, compras completas con órdenes de compra, POS offline, consolidación entre empresas.
