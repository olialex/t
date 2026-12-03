# Pasos 3 y 4: archivos de esta entrega

Descomprime desde la carpeta raíz del proyecto (donde está package.json):

    unzip -o pasos-3-y-4.zip

`-o` reemplaza los archivos que ya existen. Los marcados NUEVO no existían antes.

Después prueba:

    node --test "tests/*.test.ts"
    npm run dev

NUEVOS: src/lib/collections.ts, src/pages/[tenant]/catalogo/index.astro,
src/pages/[tenant]/catalogo/[categoria].astro, tests/collections.test.ts
Todo lo demás reemplaza a la versión anterior.

Si tu Supabase ya tiene tablas, ejecuta la sección 8 de supabase/panel.sql (agrega slug a categorías y
starts_at/ends_at a colecciones) y vuelve a correr la sección del trigger (cambió).
