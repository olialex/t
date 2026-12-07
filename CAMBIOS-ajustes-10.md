# Ajustes 10

**Se instala encima de ajustes-9:** `unzip -o ajustes-10.zip -d .` (solo archivos cambiados; sin migraciones).

## Qué cambia
1. **Menú lateral**: ya no se estira ni muestra el scroll del panel. Arriba la marca, en medio el menú (si no cabe, hace scroll solo ahí, con barra fina que aparece al pasar el ratón) y abajo un pie fijo y más compacto: tema, «Ver tienda» y «Salir» en una fila, y el correo.
2. **Colecciones** rediseñadas como Categorías: tarjetas con collage de fotos, cantidad de productos, Editar y Borrar. Editor en dos columnas: nombre y botones a la izquierda; a la derecha los productos con foto, buscador, «Solo elegidos», «Elegir los que se ven» y «Quitar todos». Se quitó el título duplicado.
3. **Apariencia**: la vista previa «Escritorio» ahora se dibuja a 1280 px reales y se reduce para caber (antes se veía como móvil). Botón **Vista amplia**: la vista previa ocupa todo el ancho y los ajustes pasan a un panel flotante a la derecha, que se puede ocultar. «Vista dividida» vuelve al modo normal. En pantallas pequeñas queda apilado como antes.
4. **Dos columnas** en Ajustes (pedidos + inventario / precios + SEO), Asistente y Equipo cuando la pantalla es ancha (≥1100 px); una columna en móvil. También se quitaron los títulos duplicados de Equipo e Inventario.
5. Se silencia el aviso de accesibilidad de `AboutCarousel` (el carrusel usa flechas del teclado a propósito).

## Límites
- Sigo sin poder compilar Svelte aquí: probé con maquetas HTML + el CSS real, 310 tests, tsc sin errores y revisión de estructura. Revisa en pantalla.
- Las flechas de los sliders quedan como estaban; las afinamos cuando quieras.
- Dashboard y Categorías no se tocaron.
