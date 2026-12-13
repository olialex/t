# Ajustes 15

1. **Colecciones (slider)**: siempre muestra todo si cabe (4 por slide en escritorio, 2 en móvil, máx. 5 slides). Nunca deja un slide de 1–2 productos (si sobran, se quitan del slide y queda la flecha «Ver más» de la cabecera). La tarjeta «Ver más» solo sale cuando de verdad no caben todos en 5 slides. (`src/lib/slider.ts`, `CollectionShelf.svelte`)
2. **Palabras genéricas**: «Tallas y colores» → «Opciones»; «Se vende bien con…» → «Combos»; ejemplos: Color, Tamaño, Sabor, Modelo…
3. **Fotos duplicadas (IA)**: ahora cada foto se guarda UNA sola vez en Supabase. Se recuerda la huella de cada foto subida (también entre sesiones, en el navegador); si la misma foto entra por el asistente IA o por «Añadir fotos», se reutiliza la URL ya subida en vez de subirla otra vez. (`src/lib/image-registry.ts`, `PhotoAssist.svelte`, `ImageUploader.svelte`)
   - Nota: las copias que ya están en tu bucket de antes no se borran solas; puedes borrarlas a mano en Storage.
4. **Panel simple**: `src/lib/simple-mode.ts` oculta por ahora: Propiedades del producto, SEO del producto, SEO de inicio/catálogo/colecciones y «Orden» en Ajustes. Para volver a mostrarlo, pon `true`. Los datos no se tocan.

## 15b — foto repetida con «Añadir fotos»
Causa probable: el mismo archivo llegaba dos veces a `add()` casi a la vez y las dos llamadas pasaban el filtro (la huella SHA-256 es asíncrona). Ahora `claimFile` reserva el archivo al instante, y al guardar el producto `dedupeByDigest` quita fotos con la misma huella. Los productos que ya tenían la foto repetida guardada hay que corregirlos a mano (quitar la segunda foto).

## 15c — la causa REAL de la foto "repetida"
`uniqueGallery(gallery, product.image)` añadía `product.image` (la MINIATURA, otra URL) como una foto más. Un producto con 1 sola foto subida mostraba 2 (completa + miniatura). Arreglado: la miniatura solo se usa si la galería está vacía. Se arregla también para productos ya guardados (no hay que tocar datos). `product-presentation.ts`, `ProductCard.svelte`, test de regresión.
