# Ajustes 7 — Colores, propiedades del producto e IA

## Instalar
1. `unzip -o ajustes-7.zip -d .`
2. `pnpm dev` (no hay migraciones ni variables nuevas).

## Qué cambia
**Opciones con selector de colores** (panel → producto → «Tallas, colores y otras opciones»)
- Cada opción es de tipo **Texto** (S, M, L…) o **Colores**.
- Texto: escribe y pulsa Enter o coma; cada valor es una etiqueta que se quita con ✕. También puedes pegar «S, M, L» de una vez.
- Colores: toca el círculo para abrir el selector de color; el nombre se sugiere solo («Rojo», «Azul marino»…) y puedes cambiarlo. Hay colores rápidos y «+ Otro color».
- «Así lo verá el cliente»: vista previa con las muestras clicables.
- En la tienda, la muestra elegida ahora muestra un ✓ (no depende solo del color).

**Propiedades del producto** (nuevo desplegable «Propiedades del producto»)
- Botón «+ Añadir propiedad»: nombre + valor, con sugerencias (Material, Medidas, Peso, Garantía…), subir/bajar y quitar. Enter pasa de nombre a valor y crea otra fila.
- En la ficha pública aparece como tabla moderna «Detalles del producto» con el nombre de la propiedad resaltado (en móvil se apila).

**IA** (subir fotos): además de título, descripción y SEO, ahora lee los colores con su tono exacto y las propiedades visibles (material, medidas, composición…). No pisa lo que ya escribiste: solo añade propiedades con nombre nuevo; «Reemplazar lo que ya escribí» las reescribe. Abre solos los desplegables para que revises.

**Seguridad:** los colores guardados se validan (#RRGGBB) antes de llegar a la página; propiedades y opciones se limpian al guardar (sin filas vacías ni repetidas).

## Archivos nuevos
src/lib/product-props.ts · src/admin/components/OptionsEditor.svelte · src/admin/components/SpecsEditor.svelte · tests/product-props.test.ts

## Limitaciones
- No se compiló Svelte/Astro aquí: probé la lógica con 297 tests y revisé el diseño con un maqueta HTML con tus CSS reales (escritorio y móvil), pero no la pantalla real.
- La importación CSV no trae propiedades todavía (las opciones con color ya funcionaban: `Color: Rojo=#D93636|Azul`).
- Las sucursales (ajustes-6) tocan archivos que tú cambiaste después; cuando las quieras instalar las rehago sobre tu versión actual.
