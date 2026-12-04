# Ajustes 5 · Producto desde fotos con IA

`unzip -o ajustes-5.zip -d .` · ejecutar en Supabase `supabase/migrations/20261210000000_ia_fotos_listo_web.sql` · `npm test`

## Cómo se usa
En **Productos → Nuevo producto** aparece «Rellenar con fotos (IA)» (solo dueño, plan premium).
1. Sube 1–3 fotos (producto completo + etiqueta), opcionalmente escribe qué es.
2. «Analizar con IA»: lee la etiqueta y rellena **solo los campos vacíos** (nombre, descripción, código, categoría, opciones, precio si está impreso).
3. Te dice qué rellenó y **qué debes completar tú** (talla, color, precio…). Nada se publica solo: revisas y pulsas Guardar.
4. Si tu plan de IA es «pro»: la foto principal se genera con fondo blanco. Se guardan también tus fotos originales (puedes quitar las que no quieras).

## Planes y cupos (por tienda y mes; se cambian en `src/lib/ai/product-photo.ts`)
| Plan de IA (superadmin) | Productos con IA | Fotos fondo blanco |
|---|---|---|
| off | no disponible | – |
| basic | 100 | no (solo datos) |
| pro | 300 | 100 |
Además el panel exige plan Premium. Si se acaba el cupo de fotos, igual se leen los datos.

## Lo que hay que tener
- `GEMINI_API_KEY` (la misma del asistente) y `SUPABASE_SERVICE_ROLE_KEY`.
- Opcional: `GEMINI_IMAGE_MODEL` (por defecto `gemini-2.5-flash-image`), `GEMINI_MODEL` para la lectura.

## Honestidad con el cliente final
La IA puede alterar detalles al limpiar el fondo (color, logo, texto). Por eso la foto original se conserva y el panel avisa que se revise. Si la foto limpia no se parece al producto, bórrala y deja la original.
