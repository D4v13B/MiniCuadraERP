# Asistente IA

## Qué puede hacer
- Responder **cómo se hace** algo en CuadraERP, citando estas guías como [1], [2]…
- Consultar **datos reales**: ventas, existencias, cartera, balance de prueba, KPIs.
- **Proponer acciones**: crear un cliente, un pedido, confirmarlo, facturarlo o registrar un movimiento de inventario.

## Seguridad
- Usa **sus** permisos: si su rol no puede ver el balance, el asistente tampoco.
- **Nunca ejecuta cambios por su cuenta**: cada acción aparece como una tarjeta con los datos y los botones **Confirmar** y **Rechazar**. Solo al confirmar se ejecuta, y queda en auditoría con el canal `ai`.
- Tiene límites de uso: mensajes por minuto por usuario y tokens diarios por tenant (todas sus empresas comparten el cupo).

## Ejemplos
- "¿Cómo cierro el mes?"
- "¿Cuántas laptops hay en bodega?"
- "Crea el cliente Panadería La Espiga con RUC 8-123-456"
- "Factura el pedido confirmado de Ferretería Istmo"
