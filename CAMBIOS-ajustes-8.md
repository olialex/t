# Ajustes 8 — Categorías, foto duplicada, texto de opciones y nuevo diseño del panel

(Se instala encima de ajustes-7.)

## Instalar
1. `unzip -o ajustes-8.zip -d .`
2. `pnpm dev` (sin migraciones ni variables nuevas).

## Qué cambia
- **Texto «Las opciones son opcionales…»**: quitado de la ficha y del modal del producto.
- **Categorías**: antes no existía ninguna pantalla para crearlas (solo nacían al importar CSV). Ahora:
  - Pestaña nueva **Categorías** (solo dueño): crear, subcategorías (2 niveles), renombrar, mover y eliminar. No deja borrar una categoría con productos o subcategorías (te dice cuántos).
  - En el editor de producto, botón **+ Nueva categoría**: se crea al momento y queda elegida.
- **Foto duplicada**:
  - Con la IA se guardaban la foto limpia (fondo blanco) Y la original. Ahora se guarda solo la limpia (si no se generó, se guardan las que subiste).
  - La subida normal ignora el mismo archivo si el navegador lo entrega dos veces o si esa imagen ya está en la lista.
  - Si te sigue pasando, dime exactamente qué pasos haces (con o sin IA, dónde subes la foto) para reproducirlo.
- **Panel nuevo**: menú lateral en píldoras (flotante abajo en móvil), tarjetas redondeadas, primera cifra del resumen resaltada, botones en píldora, secciones de Ajustes en **acordeón** (con flecha).
- **Tema claro / oscuro / automático** con selector (barra lateral; botón ☾/☀ arriba en móvil). Se recuerda en el navegador y no parpadea al cargar. El oscuro usa fondo gris carbón, tarjetas casi negras y acento lila-azulado; el color de acento se cambia en `src/styles/admin.css` (`--a-accent`, `--a-accent-ink`, `--a-accent-soft`).
- La pantalla de superadmin comparte los colores y respeta el tema elegido (sin selector propio todavía).
- Iconos nuevos para el menú (resumen, inventario, equipo, ajustes, categorías, sol, luna).

## Archivos nuevos
src/lib/category-admin.ts · src/admin/theme.ts · src/admin/components/CategoriesView.svelte · src/admin/components/ThemeToggle.svelte

## Limitaciones
- No se compiló Svelte/Astro aquí: 300 tests pasan y el diseño lo revisé en una maqueta con tu CSS real (oscuro y claro en escritorio, oscuro en móvil), pero no en la pantalla real. Revisa sobre todo Productos, Inventario, Pedidos y la hoja del editor, que no están en la maqueta.
- El rediseño es sobre todo de estilos: Productos, Pedidos e Inventario heredan el nuevo look; si alguna pantalla queda rara, mándame captura.
- Las sucursales (ajustes-6) siguen pendientes de rehacer sobre tu versión actual cuando las pidas.
