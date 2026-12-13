# Ajustes 14 — 2 paquetes, panel por plan, relleno 8px, campos alineados

## Planes
- **2 paquetes**: Esencial y Pro (los `max` cuentan como Pro). **Pro: IA sin límite** (servidor y pruebas actualizados).
- **Cada plan ve solo lo suyo**: ya no hay pestañas bloqueadas, candados, «★ Pro» ni avisos de mejora. Esencial no ve Asistente, Diseño general, Pie de página, orden de secciones ni sus controles avanzados.
- «Mi plan» (Ajustes) lista solo lo incluido. Superadmin → Planes sigue mostrando la matriz completa.

## Diseño
- **Relleno de 8px** en marco, tarjetas, acordeones y hojas laterales.
- **Campos alineados**: las filas de 2–3 campos usan rejilla compartida (etiqueta, control y mensaje en las mismas líneas aunque una etiqueta ocupe dos renglones).
- **Editor de producto reorganizado**: nombre → precios → categoría (con «+») y stock en una línea → visible → fotos; lo demás en acordeones (Detalles, Tallas y colores, Propiedades, Se vende bien con…, SEO).
- **Redes sociales**: icono y «Quitar» arriba; Texto y Enlace alineados debajo.
- **Tooltips «?»** en vez de párrafos en: Ajustes, Equipo, Asistente, Apariencia, secciones, Producto, Importar, Inventario, Colecciones, Estantes, Opciones, Propiedades, Relacionados, SEO, Panel.

## Verificado
Pruebas (346/347; la restante necesita `pnpm install`), tipos y estructura Svelte sin errores; maqueta con el CSS real (escritorio y móvil) con alineación correcta. **No compilé Svelte**: pruébalo y dime qué falla.
