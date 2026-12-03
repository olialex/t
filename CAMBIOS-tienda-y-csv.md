# Panel de tienda + tienda pública con TU Supabase + importar CSV

## 1) Instalar
1. `unzip -o tienda-y-csv.zip -d .`
2. En Supabase (SQL Editor) ejecuta UNA migración: `supabase/migrations/20261205000000_panel_tienda_listo_web.sql`
   (se puede ejecutar varias veces; no cambia ni borra nada tuyo).
3. `pnpm dev` y prueba. No hay paquetes nuevos.

## 2) Qué hace la migración (lo mínimo que faltaba sobre tu base)
| Qué | Para qué |
|---|---|
| `save_products(tenant, filas)` | Guarda 1 o hasta 500 productos con sus imágenes de una vez. Lo usan el editor, la edición en lote y el CSV. Usa tus políticas RLS (no se salta nada). |
| `expire_offers_due()` | Cierra las ofertas vencidas. La tienda la llama al cargar para que el precio mostrado sea el que se cobra. |
| Política en `product_collections` | La tienda pública necesita leer qué producto está en cada colección. |
| `create_order_public(...)` | Llama a TU `create_order` y conserva el código corto (A7K2QX) que el cliente ya vio en WhatsApp. |
| Guardia en `tenant_settings` | Un plan **basic** no puede guardar personalización premium ni aunque manipule la petición. |
| Realtime | Para `products`, `orders` y `tenant_settings` (si no estaban). |
| Bucket `store-assets` | Acepta también JPEG (imagen para compartir en redes). |

## 3) Cómo se conecta con tu esquema (todo en `src/lib/data/db-map.ts`)
- **Productos**: `price_usd` es el precio vigente; la oferta usa `regular_price_usd` + `offer_percent`. Subtítulo, SKU, etiqueta, SEO, specs y enlaces anteriores van dentro de `attributes.meta`, y las características (talla, color) en `attributes.fields`, que es lo que ya entiende tu `create_order`. Los campos de texto libre de tu base y claves extra se conservan intactos.
- **Imágenes**: `product_images` (`path_full`, `path_thumb`). Al subir una foto se crea también una miniatura de ~480 px: las cards y el carrito cargan ~100 KB en vez de la foto completa. Se comprime a WebP y se baja la calidad si pasa de 1 MB (tu bucket lo exige).
- **Tasa del dólar**: la tienda usa `get_effective_rate` y `tenant_settings.show_bs`. En Ajustes el comerciante elige *Automática* (la del día) o *Manual* (`rate_mode`/`manual_rate`).
- **Pedidos**: estados `pendiente → confirmado → pagado → completado` (cancelado desde los tres primeros), igual que tu `orders_guard_update`. «Entrega: …» viaja dentro de `notes`.
- **Planes**: `pro` y `max` = premium en el panel; `basic` = básico.
- **Tema y contenido**: se guardan en `tenant_settings.theme` y `.content` (con una marca `v: 2`). Si en tu base ya hay `content` de otro formato, se ignora y se usan los valores por defecto (no se borra nada hasta que guardes).
- **Stock**: cambiar solo el stock usa tu `adjust_stock` (queda en el historial y lo pueden hacer los empleados con permiso).
- **Ofertas, colecciones, categorías con padre**: se leen tal cual de tus tablas.

## 4) Importar CSV (Productos → «Importar CSV»)
Pega el texto desde Excel/Google Sheets o elige un archivo. Se detecta solo el separador (`,` `;` tabulador). **Primero ves una revisión fila por fila; no se guarda nada hasta pulsar «Importar».**

Columnas reconocidas (español o inglés, en cualquier orden): `nombre`, `precio`, `precio anterior`, `stock`, `categoría`, `descripción`, `subtítulo`, `sku`, `etiqueta`, `visible`, `imágenes`, `opciones`, `enlace`. Solo **nombre** y **precio** son obligatorias.
- Precios: `12,50`, `12.50`, `1.234,50`, `1.500` (= 1500), `$ 9`.
- Stock vacío = sin control de stock.
- Categoría: `Ropa` o `Ropa > Camisetas` (2 niveles). Las que no existan se crean; sin categoría → «General».
- Imágenes: enlaces `https://…` separados por `|` o espacio.
- Opciones: `Talla: S|M|L; Color: Rojo=#C0392B|Azul`.
- Si el producto ya existe (mismo SKU o nombre) eliges: actualizarlo (solo cambia las columnas que traes) u omitirlo.
- Una fila con error no se importa; las demás sí. Máximo 1000 por vez y 5 MB. Botón «Descargar plantilla».
- Se ve al instante y se envía en segundo plano en lotes de 200 (una sola acción en la cola, aunque sean 1000 productos).

## 5) Mejoras aplicadas (buenas prácticas)
- **Caché**: el HTML de la tienda lleva `Cache-Control: s-maxage=60, stale-while-revalidate=300` (Cloudflare puede servirlo sin ir a Supabase); el panel y la vista previa van `no-store`.
- **Conexión anticipada** (`preconnect`) a Supabase Storage para las fotos.
- **Menos peticiones**: el panel lee con paginación de 1000, guarda en lote y la tienda pide las columnas justas en paralelo.
- **SEO/compartir**: la imagen para compartir un producto usa la foto grande, no la miniatura.
- **Seguridad**: el plan se hace valer en la base de datos, no solo en la pantalla.

## 6) Verificado y NO verificado
- ✔ 188 pruebas (CSV, importación, traducción a tu esquema, cola, estados de pedido, planes, tasa) y tipos TypeScript sin errores.
- ✔ Pantalla de importación revisada en Chromium con tu CSS (móvil, escritorio, modo oscuro): sin scroll horizontal, controles ≥ 34 px.
- ✘ Los `.svelte` / `.astro` no se pueden compilar aquí: si al correr `pnpm dev` algo falla, pégame el error.
- ✔ La migración se probó en un Postgres 16 real (con un reemplazo simple de las piezas de Supabase) encima de TODAS tus migraciones: se aplica sin errores y se puede repetir. Comprobado: guardado en lote con imágenes y límite de 500, ofertas (editar precio, quitar oferta, vencimiento), aislamiento entre tiendas (RLS), categoría de otra tienda rechazada, pedido anónimo que conserva el código corto, opción/stock inválidos rechazados, estados de pedido, guardia de plan (básico solo cambia el acento; premium sí), lectura pública de colecciones (oculta si la tienda está suspendida) y permiso de stock del empleado.
- ✘ No se probó contra tu proyecto real de Supabase (puede haber diferencias de permisos): ejecuta la migración y revisa un producto, una oferta, un pedido y una importación pequeña (5 filas) antes de subir cientos.

## 7) Pendiente / límites conocidos
- Gestión de equipo (empleados, permiso de stock) y editar colecciones desde el panel: tus funciones `team_*` ya existen, falta la pantalla.
- El panel de un empleado sin permiso de stock puede intentar cambiarlo: la base lo rechaza y se avisa.
- Si editas a mano un producto en los segundos posteriores a importarlo, esa edición puede rechazarse (el producto aún no llegó al servidor); se avisa y se puede repetir.
- Si `show_bs` está activo pero no hay ninguna tasa cargada, la tienda no muestra bolívares hasta que exista.
