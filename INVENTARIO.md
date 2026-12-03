# Inventario preventivo

## Instalar
1. `unzip -o inventario.zip -d .`
2. En Supabase (SQL Editor) ejecuta `supabase/migrations/20261206000000_inventario_listo_web.sql` (se puede repetir).
3. `pnpm dev` → pestaña **Inventario** (también la ven los empleados).

## Qué hace
- **Clase ABC** por ingresos de los últimos N días: A = 80 % de las ventas, B = hasta 95 %, C = el resto y lo que no se vende.
- Por producto: **venta diaria**, **disponible** (stock − pedidos abiertos: pendiente, confirmado, pagado), **cobertura en días**, **lead time**, **colchón de seguridad** por clase y **punto de reorden** (venta diaria × lead time + colchón).
- **Semáforo**: 🔴 Crítico (cobertura < lead time) · 🟡 Preventivo (hasta lead time + colchón + 5 días) · 🟢 Óptimo · Agotado · Sin ventas · Sin control.
- **Compra sugerida**: cubre lead time + colchón + 14 días. Botón para bajarla en CSV (Excel / Sheets).
- **Conteo de hoy**: 10 productos clase A por día, rotando hasta recorrerlos todos. Conteo ciego: no ves la cantidad del sistema hasta escribir la tuya; si difiere, «Ajustar» actualiza el stock y queda en el historial.
- **Ocultar en la tienda** desde la fila de un producto crítico o agotado (solo el dueño).
- **Ajustes → Inventario**: días de ventas a mirar (30 por defecto), lead time general (7), colchón de seguridad A/B/C (5/3/2). El lead time también se ajusta por producto en la tabla.

## Cambio en la base (importante)
Tu `create_order` solo comprobaba que lo pedido no superara el stock; **nada lo descontaba después**. La migración añade un trigger: cuando un pedido pasa a **completado** se resta del stock (solo productos con control de stock, nunca baja de 0) y se anota en el historial como «Pedido ABC123». «Completado» es final, así que descuenta una sola vez. Ya no se descuentan los pedidos completados antes de instalar esto: si hace falta, ajusta esos productos con un conteo.

## Verificado / no verificado
- ✔ 203 pruebas (cálculo ABC, cobertura, semáforo, conteo rotativo, CSV, lead time, ajustes).
- ✔ Trigger probado en Postgres 16 real: descuenta una vez, registra el movimiento, no toca stock ilimitado; se aplica 2 veces sin error.
- ✔ Maqueta con tu CSS en Chromium (escritorio y móvil oscuro): sin scroll horizontal.
- ✘ Los `.svelte` no se compilan aquí. No probado contra tu Supabase real.

## Límites
- Usa los últimos 500 pedidos del panel; si no cubren la ventana, aparece un aviso.
- La tienda pública sigue validando contra el stock físico (no el disponible).
- Los pedidos pendientes cuentan como comprometidos aunque sean pruebas: cancélalos para liberar.
