# Guía para el contador

## Contabilidad integrada
Las facturas y los movimientos de inventario generan sus asientos automáticamente y ya posteados. Usted registra los asientos manuales (gastos, ajustes, provisiones) y cierra los periodos.

## Cierre de mes recomendado
1. Revise el **libro diario** filtrando por estado *borrador*: no se puede cerrar un periodo con borradores.
2. Revise el **balance de prueba**: los débitos deben ser iguales a los créditos.
3. Revise la **cartera por edades** y el **inventario valorizado** contra las cuentas 1.1.03 y 1.1.05.
4. Vaya a **Contabilidad → Periodos** y presione **Cerrar** en el mes. Después del cierre no se puede postear nada con fecha de ese mes.

## Correcciones
Un asiento posteado no se modifica ni se elimina. Si es manual, use **Reversar**: se crea un asiento con los débitos y créditos invertidos que referencia al original. Los asientos automáticos (de factura o de inventario) se corrigen desde su documento de origen.

La reversa se fecha hoy, requiere el permiso de postear asientos, falla si el periodo actual está cerrado y un asiento no se puede reversar dos veces.
