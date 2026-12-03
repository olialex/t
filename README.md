# Tienda pública (agnóstica) — Astro + Svelte + TypeScript + Supabase

Versión pública del catálogo con pedido por WhatsApp. No tiene nada de un rubro concreto:
textos, colores, categorías y productos vienen de la configuración del comercio.

## 1. Ponerla a funcionar (paso a paso)

1. Copia esta carpeta a tu proyecto (o usa una carpeta nueva).
2. Instala dependencias: `pnpm install`
3. Copia `.env.example` a `.env`. **Déjalo vacío** para ver la tienda con datos demo.
4. Arranca: `pnpm dev` y abre http://localhost:4321 (te lleva solo a la tienda demo: `/demo`).
5. Pruebas de la lógica: `pnpm test`  ·  Revisión de tipos: `pnpm check`

## 2. Qué hay en cada carpeta

| Carpeta | Para qué sirve |
|---|---|
| `src/types.ts` | La "forma" de todos los datos (producto, categoría, configuración…). Empieza leyendo este. |
| `src/lib/` | Lógica pura sin pantalla: filtros, carrito, mensaje de WhatsApp, tema/colores. Tiene pruebas. |
| `src/lib/data/` | De dónde salen los datos: `demo.ts` (ejemplo) y `supabase.ts` (plantilla real). |
| `src/stores/` | Estado compartido entre islas (bolsa, panel abierto, filtros, aviso). |
| `src/components/` | `.astro` = partes estáticas (hero, about, footer). `.svelte` = partes interactivas (islas). |
| `src/pages/` | `[tenant]/` (inicio, `colecciones`, `producto/[slug]`), `admin/`, `api/orders` y `/` (redirige a la tienda por defecto). |
| `src/styles/global.css` | Todo el CSS. Los colores NO están escritos aquí: llegan como variables CSS. |

## 3. Cómo funciona (idea corta)

- **Una sola configuración manda** (`StoreConfig`): secciones y su orden, hero, tema, textos, WhatsApp…
  Para otro comercio solo cambian los datos, no el código.
- **Páginas casi sin JavaScript**: solo las partes que se mueven son islas de Svelte
  (categorías, colecciones, catálogo con filtros, bolsa, modal, menú móvil).
- **Paneles = `<dialog>` nativo** (filtros, bolsa, menú y detalle de producto). El navegador ya maneja
  el foco, la tecla Esc y el fondo; `Dialog.svelte` solo añade clic-en-fondo y bloqueo de scroll.
- **Pedido**: el cliente arma la bolsa → pone su nombre → se abre WhatsApp con el pedido ya escrito y, en
  paralelo, se intenta guardar en `/api/orders`. Si eso falla, la venta sigue por WhatsApp igual.
- **Filtros en la URL**: `/demo?categoria=hogar&orden=price-asc` se puede compartir y funciona sin JS.
  Esas variantes llevan `noindex` y su canónica es el inicio (Google no indexa miles de páginas de filtros).

### URLs por cliente (paso 1)

- Primera versión: `midominio.com/<cliente>` · `/<cliente>/colecciones/<slug>` · `/<cliente>/producto/<slug>`.
- **Todo enlace interno se arma con `src/lib/urls.ts`** (`makeUrls(base)`); nunca escribas `/colecciones` a mano.
  Los enlaces guardados en la configuración (`"/colecciones"`, `"#nosotros"`) son relativos a la tienda y se convierten solos.
- Las islas de Svelte reciben `base` (texto: `"/demo"`) porque no pueden recibir funciones.
- Nombres reservados (no se pueden usar como cliente): `admin`, `api`, `colecciones`, `catalogo`, `producto`…
- **Pasar a subdominios más adelante:** pon `PUBLIC_URL_MODE=subdomain` (los enlaces dejan de llevar `/<cliente>`)
  y añade un `src/middleware.ts` que lea el subdominio y reescriba la ruta a `/<cliente>/…`. Ese middleware no está
  hecho todavía; los componentes no necesitan cambios.

### Página de producto, SEO y Open Graph (paso 2)

- `/<cliente>/producto/<slug>`: galería, opciones **opcionales**, cantidad, botón de WhatsApp, descripción,
  características y productos relacionados. Si no existe → 404.
- `src/lib/seo.ts` decide título (máx. 60), descripción (máx. 155), canonical, imagen y datos de Google. Si el producto
  no tiene `seo.title`/`seo.description`, se generan solos con el nombre, el precio y la tienda.
- `Seo.astro` dibuja en `<head>`: `canonical`, Open Graph (`og:*`, `product:price:*`), tarjeta de X y JSON-LD
  (`Product` con precio y disponibilidad + `BreadcrumbList`). Se generan en el servidor (los rastreadores de WhatsApp
  y Facebook no ejecutan JavaScript).
- **Cambiar el enlace de un producto** (campo "Enlace del producto" del editor) guarda el anterior en `previousSlugs`
  y la tienda redirige con **301** a quien entre por el viejo.
- Variables nuevas en `.env`: `PUBLIC_SITE_URL` (dirección pública, para canonical y Open Graph) y `PUBLIC_URL_MODE`.

### Catálogo, categorías y colecciones (pasos 3 y 4)

| Dirección | Qué es | ¿Se indexa? |
|---|---|---|
| `/<cliente>` | Inicio con filas de colecciones | Sí (con filtros: no, y apunta al inicio) |
| `/<cliente>/catalogo` | Catálogo completo; filtros en la URL | Sí (con filtros: no, canónica `/catalogo`) |
| `/<cliente>/catalogo/<categoria>` | Página de una categoría (incluye subcategorías) | Sí; sin productos da 404 |
| `/<cliente>/colecciones` | Colecciones por secciones: Destacadas, De temporada, Todas | Sí |
| `/<cliente>/colecciones/<slug>` | Una colección | Sí; oculta, vacía o fuera de fechas da 404 |

- **Novedades** (productos de los últimos 45 días, o con la etiqueta «Nuevo» si no tienen fecha) y **Ofertas** (con precio anterior mayor) son automáticas. El comerciante puede ocultarlas (plan básico): desaparecen del inicio, de `/colecciones` y su dirección da 404.
- **Otras colecciones en el inicio** (máx. 2 más) y fechas de temporada (`startsAt`/`endsAt`): plan premium.
- **3 diseños de card** (`theme.cardStyle`): `classic`, `boxed`, `overlay`. Es el mismo HTML; `<html data-card="…">` cambia el CSS. Se elige en Apariencia (premium) y se ve al instante en la vista previa.
- **Móvil**: 6 px al borde y 8 px entre cards (`.container--tight`). Las filas del inicio son un carrusel con aviso «Desliza para ver más»; en escritorio son una cuadrícula de 4 columnas y 2 filas como máximo.
- La card solo tiene el botón de añadir. Elegir talla/color es opcional (foto = vista rápida, o la página del producto).

### SEO por página, imágenes, mapa del sitio y tasa (pasos 5 y 6)

- **Ajustes → Buscadores y redes (SEO):** título, descripción e imagen para compartir del inicio, el catálogo y las colecciones; y dentro de cada producto, su propio SEO. Cada grupo trae vista previa de **Google** y de **WhatsApp**, contadores (60 y 155 letras) y, si lo dejas vacío, un texto automático.
- **Imagen para compartir:** se sube desde el panel y se convierte sola a JPG de 1200×630 (recorte centrado) de menos de 300 KB. Si no hay una, se usa la primera foto o la imagen del inicio.
- **Asistente de SEO** (plan premium): botón «Escribir con el asistente». Hoy usa una **plantilla** (`src/lib/seo-assistant.ts`); para conectar un modelo real solo se cambia `getSeoGenerator()` y el panel sigue igual. Siempre se puede editar lo que escribe.
- **Fotos:** al subirlas se renombran con el título (`camiseta-basica-2.webp`) y su `alt` es el título (el asistente lo hace más descriptivo: «Camiseta básica, camisetas», «… – vista 2»). Cambiar el nombre del producto después no renombra fotos ya subidas.
- **Mapa del sitio:** `/<cliente>/sitemap.xml` (solo páginas que existen hoy y se indexan) y `/robots.txt` (bloquea `/admin` y lista los mapas de todas las tiendas).
- **Tasa en Bs:** cada tienda tiene su tasa; si lleva más de 2 días sin cambiarse, el Resumen avisa y deja actualizarla en un paso. Se guarda la fecha de la última actualización.

## 4. Conectar Supabase (lo único que debes ajustar)

1. Rellena `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY` en `.env`.
2. Abre `src/lib/data/supabase.ts`: los nombres de tablas/columnas (`tenants`, `categories`, `products`,
   `collections`, `collection_products`, `price_usd`…) son **supuestos**; cámbialos por los de tu esquema.
3. Abre `src/pages/api/orders.ts`: ajusta el nombre y parámetros de tu función `create_order`.
4. La apariencia (tema, hero, about…) se lee de `tenants.config` (jsonb; si tu tabla aún usa `settings`, también se lee)
   con la forma de `StoreConfig`. Los productos pueden traer `seo` (jsonb) y `previous_slugs` (text[]): ver `supabase/panel.sql`.

Si el comercio no existe, la página responde 404. Si Supabase falla, se muestra el error (no se enseña el demo con la
URL de un cliente real).

## 5. Personalizar sin tocar componentes

En `demo.ts` (o en `tenants.settings`): `theme.preset` (`minimal`, `warm`, `night`), `theme.accent` (hex),
`theme.radius` (0–28), `theme.font`, `theme.cardRatio`, `hero.layout` (`image` o `split`),
`sections` (orden y visibilidad). Si el acento elegido no es legible, el tema lo corrige solo.

## 6. Panel de gestión (`/admin`)

Entra a `http://localhost:4321/admin`. Sin Supabase configurado funciona en **modo demo** (datos en tu navegador):
correo cualquiera + contraseña `demo`. Si el correo empieza por `staff` entras como empleado; por `super`, como superadmin.
Dentro hay "Herramientas de la demo": simular un pedido nuevo, cambiar entre plan Básico y Premium, reiniciar datos.

| Pantalla | Qué hace | Quién |
|---|---|---|
| Resumen | Pedidos y ventas de hoy/7 días, más vendidos, stock bajo | dueño |
| Productos | Tabla con precio/stock/visible editables **en la misma fila**, botones − y + de stock, acciones en lote (mostrar, ocultar, ±stock, % de precio, mover, eliminar), búsqueda sin tildes, editor con fotos (se convierten a WebP) | todos (el empleado no borra ni cambia precios en lote) |
| Pedidos | Llegan en vivo, estados Pendiente → Confirmado → Completado / Cancelado | todos |
| Apariencia | Editor + **vista previa en vivo** (iframe) · botón "Publicar" | dueño |
| Asistente | Nombre, tono, bienvenida, conocimiento, preguntas frecuentes, vista del prompt | dueño, Premium |
| Ajustes | WhatsApp, entregas, envío gratis, tasa en Bs, SEO | dueño |

**Planes.** Básico: marca (nombre, logo, color), portada (hero) y banner. Premium: además tema, tipografía, orden de secciones,
textos y asistente. Las reglas están en una sola tabla (`src/lib/plans.ts`). La interfaz las aplica, y la base de datos las
**hace cumplir de verdad** con el trigger de `supabase/panel.sql` (nadie se salta el plan editando peticiones).
El plan se cambia desde el dashboard de Supabase, no desde el panel.

**Tiempo real.** Cada cambio se ve al instante en pantalla (optimista) y se envía al servidor; si falla, solo esa fila
vuelve atrás y aparece un aviso. Los cambios de otras personas llegan por Supabase Realtime y se mezclan sin pisar cambios
más nuevos (`applyChange`). La vista previa no usa servidor: se envía la configuración al iframe con `postMessage`.

**Conectar Supabase al panel**
1. Ejecuta `supabase/panel.sql` (plantilla: **revisa nombres de tablas/columnas** y ajústalos a tu esquema).
2. En `.env` pon `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY` y `PUBLIC_TENANT_SLUG`. Con eso el panel usa
   `src/admin/repo-supabase.ts` en lugar del modo demo (busca los comentarios `AJUSTAR`).
3. Crea los usuarios en Supabase Auth y añádelos a `tenant_members` con su rol (`owner` o `staff`).

**Archivos clave:** `src/admin/state.ts` (estado compartido), `src/admin/repo*.ts` (datos), `src/admin/components/*` (pantallas),
`src/lib/{plans,products-admin,orders-admin,dashboard,assistant,image,preview-bridge}.ts` (lógica probada).
Requiere Svelte ≥ 5.9 (usa enlaces con funciones). `tests/state.test.ts` necesita `pnpm install` (usa `svelte/store`).

## 7. Qué se probó y qué no

Probado de verdad: 119 pruebas de lógica (28 de la tienda + 31 del panel + 19 de URLs, SEO, Open Graph, página de producto y cambio de enlaces + 24 de colecciones, temporadas, categorías, estilos de card y planes + 17 de SEO, imágenes, mapa del sitio, robots, tasa y asistente; planes y roles, productos, lotes, pedidos, métricas, repositorio demo con tiempo real entre pestañas, estado con deshacer). La vista previa en vivo se probó en Chromium real (textos, imágenes, banner, orden de secciones, rechazo de mensajes de otro origen). Maquetación y contraste del panel revisados en móvil/escritorio, claro/oscuro. Además, las 28 originales de la tienda (filtros con categorías padre/hija, carrito, mensaje y enlace de
WhatsApp, validación, contraste de colores, tenant por subdominio) y el CSS/maquetación en un navegador
real (móvil 390 px y escritorio 1280 px, 4 combinaciones de tema) con revisión de desbordes y contraste.

**No probado:** las pantallas Svelte del panel no se pudieron compilar ni ejecutar aquí (revisadas a mano y con una verificación estructural de etiquetas); la compilación de Astro/Svelte (no se pudieron instalar aquí) ni la conexión real a Supabase.
Si `pnpm dev` o `pnpm check` muestra algún error, pásamelo tal cual y lo corrijo.

## 8. Siguiente paso sugerido

Conectar el chat del asistente (backend con un modelo de IA, usando el prompt que ya genera el panel), tiempo real de stock en la tienda pública, editor de ventajas/opiniones/colecciones, y página individual de producto (hoy el detalle es un modal).
