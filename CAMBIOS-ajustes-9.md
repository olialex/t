# Ajustes 9

**Se instala encima de ajustes-8:** `unzip -o ajustes-9.zip -d .` (solo trae archivos nuevos o cambiados). No hay migraciones de base de datos.

## Qué cambia
1. **Menú lateral tipo Discord**: Panel, Pedidos y Productos siempre visibles. El resto en grupos (Catálogo, Tienda, Cuenta); al abrir uno se cierra el anterior. El grupo de la pestaña actual se abre solo. En móvil se muestra plano.
2. **Combos «Completa tu compra»** (como Amazon). Cómo funciona:
   - **Manual** (manda): en el editor del producto, sección «Se vende bien con…», buscas y eliges hasta 4 (ej. teléfono → funda, protector).
   - **Automático** (solo si no elegiste ninguno): 2 productos de la misma categoría, con stock, los más vendidos primero.
   - En la ficha: casillas, total y un botón que añade todo a la bolsa (el producto principal con la talla/color/cantidad ya elegidos).
   - Amazon además usa el historial de «quién compró qué junto». Eso sería un paso futuro, necesita acumular pedidos.
   - **Sin descuento por combo**: la función `create_order` de la base de datos recalcula precios desde la tabla de productos; un descuento exigiría cambiarla.
3. **Flechas de sliders** más grandes (48 px), con color de acento y sombra. En móvil/táctil se ocultan y aparecen al tocar o deslizar (unos segundos).
4. **Redes en el pie de página**: por defecto las mismas de «Sobre nosotros»; casilla «Usar las mismas redes de Sobre nosotros» en Apariencia → Pie de página para tener otras. Editor compartido (SocialsEditor).
5. **Ajustes → WhatsApp**: tabla con celda «+58» fija y resaltada y el número al lado. Acepta 0412…, 412… o 58412…; números de otro país ya guardados se conservan.

## Límites (sé honesto con esto)
- No pude compilar Svelte/Astro aquí: probé con 310 tests de la lógica, tsc sin errores y revisión de estructura de los .svelte. **Revisa en pantalla** el menú, flechas, tabla de teléfono, pie y combo.
- Las pruebas visuales fueron en maquetas HTML con el CSS real.
- El zip de sucursales (ajustes-6) sigue sin instalar y habrá que rehacerlo sobre tu árbol actual cuando lo pidas.
- El importador CSV no incluye propiedades ni combos.

## Probar
`pnpm test`, luego `pnpm dev`: panel → menú; producto → «Se vende bien con…»; ficha del producto; Ajustes; Apariencia → Pie de página.
