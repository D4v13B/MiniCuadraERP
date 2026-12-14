# Ventas y facturación

## Cómo facturar un pedido
Abra **Ventas → Pedidos**, seleccione un pedido en estado **confirmado** y presione **Facturar**. En una sola operación el sistema:
1. Verifica las existencias en la bodega del pedido.
2. Asigna el siguiente número consecutivo de la empresa, sin huecos.
3. Descuenta el inventario al costo promedio.
4. Crea la factura con vencimiento = fecha de emisión + plazo del cliente.
5. Postea los asientos: Dr Cuentas por cobrar (total) / Cr Ingresos (subtotal) / Cr ITBMS por pagar, y Dr Costo de ventas / Cr Inventario.

Si cualquier paso falla (por ejemplo, falta stock), no se guarda nada y el número no se consume.

## Estados del pedido
Borrador → Confirmado → Facturado. Desde Borrador o Confirmado se puede Cancelar.

## ITBMS
Se calcula por línea y se redondea a 2 decimales: una línea de 2 × $100 al 7 % lleva $14.00 de ITBMS.
