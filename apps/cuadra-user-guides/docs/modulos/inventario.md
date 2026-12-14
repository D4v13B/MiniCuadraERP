# Inventario

## Registrar una entrada de mercancía
Inventario → Movimiento → **Entrada**: elija la bodega y el producto, e indique la cantidad y el **costo unitario**. El costo promedio se recalcula así: (existencia × costo actual + cantidad × costo nuevo) / existencia total. Se genera el asiento Dr Inventario / Cr Cuentas por pagar.

## Salidas y ajustes
- **Salida**: consumo interno; se valora al costo promedio y genera el asiento Dr 5.2.05 Ajustes de inventario / Cr Inventario.
- **Ajuste**: cantidad positiva (sobrante) o negativa (merma), contra la cuenta 5.2.05 Ajustes de inventario.

## Reglas
- Las existencias nunca pueden quedar negativas: si no alcanza, el sistema rechaza el movimiento.
- Los movimientos no se editan ni se borran; corrija con un ajuste.

## Reportes
Existencias por bodega, kardex de movimientos e inventario valorizado.
