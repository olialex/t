# Pasos 5 y 6: archivos de esta entrega

Descomprime desde la carpeta raíz del proyecto (donde está package.json):

    unzip -o pasos-5-y-6.zip -d .

Después prueba:

    node --test "tests/*.test.ts"
    pnpm dev

Rutas nuevas para revisar: /demo/sitemap.xml y /robots.txt
En /admin → Ajustes: «Buscadores y redes (SEO)». En cada producto: «Buscadores y redes (SEO)».
Si la tasa en Bs tiene más de 2 días, el Resumen muestra el aviso para actualizarla.

NUEVOS (no existían): src/lib/sitemap.ts, src/lib/rate.ts, src/lib/seo-assistant.ts,
src/pages/robots.txt.ts, src/pages/[tenant]/sitemap.xml.ts,
src/admin/components/SeoFields.svelte, src/admin/components/SeoPreview.svelte,
tests/seo-sitemap.test.ts
Todo lo demás reemplaza a la versión anterior.

Supabase: no hay columnas nuevas en esta entrega. Si volviste a ejecutar la sección 8 de panel.sql
del paso anterior, no hace falta nada más. El código ahora también lee category.slug,
collections.starts_at/ends_at y products.created_at (ajusta nombres en src/lib/data/supabase.ts si difieren).
