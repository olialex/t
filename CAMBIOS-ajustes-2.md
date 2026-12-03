# Ajustes 2

## Pasos para aplicarlo
1. `unzip -o ajustes-2.zip -d .` dentro de tu proyecto.
2. En Supabase (SQL editor) ejecuta `supabase/migrations/20261209000000_iconos_svg_listo_web.sql` (crea la tabla `platform_icons`).
3. Para la tasa: el script ahora lee `https://rates.dolarvzla.com/bcv/current.json` (no cambies nada más; el workflow sigue igual).
4. `npm test` y `npm run dev`.

## Qué cambió
- **Tasa**: fuente dolarvzla. Badge «Dólar BCV · Bs 932,09 · 02/12» en la cabecera de la tienda y en el carrito.
- **Precios**: el USD es más grande y grueso; el Bs queda en gris pero legible, debajo.
- **Diseño**: menos espacio entre secciones; sombra suave en cada card.
- **Categorías**: en escritorio se reparten con `space-around`; en móvil se difuminan al borde, tienen botón «Ver más» y hacen un pequeño rebote horizontal (solo a veces: con el carrusel a la vista, tras 2,5 s, máx. 2 veces, nunca si la persona ya tocó o si tiene «reducir movimiento»). Las colecciones también tienen el rebote.
- **Iconos SVG (super admin)**: pestaña «Iconos» en `/admin/super` para subir (varios a la vez), ver miniaturas y borrar. Se limpian (sin scripts, estilos ni enlaces) y la base de datos los revisa otra vez. Solo el super admin puede escribir; todos pueden leer.
- **Selector con miniaturas**: reemplaza la lista de nombres en ventajas, categorías y redes.
- **Categorías**: cada una puede tener foto propia (prioridad) o un icono de la biblioteca; si no, el icono por defecto. Se configura con el engranaje de la sección Categorías.
- **Nosotros**: página propia `/{tienda}/nosotros` con SEO (título, descripción, imagen, JSON-LD AboutPage + Organization con tus redes) y en el sitemap.
- **Redes sociales**: tantas como quieras (tope 30), con icono (red o de la biblioteca), texto y enlace; se añaden, editan y quitan en la sección «Sobre nosotros»; salen en la sección y en la página.

## Nota
Los iconos de la biblioteca los sube solo el super admin; las tiendas los eligen. Los de una sola tinta toman el color del texto.
