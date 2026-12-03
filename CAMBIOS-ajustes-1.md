# Ajustes 1: errores técnicos + asistente + tasa oficial + secciones

## Instalar
1. `unzip -o ajustes-1.zip -d .`
2. En Supabase (SQL Editor), en orden (se pueden repetir):
   - `supabase/migrations/20261207000000_tasa_oficial_listo_web.sql`
   - `supabase/migrations/20261208000000_secciones_basico_listo_web.sql`
3. Clave de Gemini (secreto del servidor, NO va en el panel): en `.dev.vars` añade `GEMINI_API_KEY=tu_clave`
   y en Cloudflare → Workers & Pages → tu proyecto → Settings → Variables and Secrets. Reinicia `pnpm dev`.
4. Tasa automática: en GitHub → Settings → Secrets and variables → Actions crea `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
   Prueba antes sin guardar: `node scripts/update-rate.mjs --dry-run` (con esas dos variables). Luego Actions → «Actualizar tasa oficial» → Run workflow.
5. Para probar lo premium (cards, tema oscuro, orden, asistente) la tienda debe estar en plan `pro` o `max` (panel de superadmin → cambiar plan).

## Qué se arregló
| Problema | Causa | Arreglo |
|---|---|---|
| La barra «cambios sin publicar» reaparecía tras guardar | Se comparaba con `JSON.stringify` (depende del orden de las claves) y la base devuelve las claves en otro orden | Comparación estable (`stableJson`) en Apariencia, Ajustes y Asistente |
| El editor de producto salía vacío (error `DataCloneError`) | `structuredClone` no puede copiar los objetos reactivos de Svelte | `deepClone` seguro (lib/clone.ts) en todos los sitios que clonaban |
| El asistente no aparecía | El chat y el endpoint no existían (solo el generador del prompt) | `components/AssistantChat.svelte` (burbuja + chat), `pages/api/assistant.ts` (Gemini), estado «IA conectada / falta la clave» en el panel |
| La tasa se escribía a mano | No había proceso automático | Base: tasa oficial en `exchange_rates` con `upsert_official_rate` (rechaza saltos > 25 %); un comercio no puede poner «manual»; `scripts/update-rate.mjs` + `.github/workflows/update-rate.yml` (lunes a viernes cada 2 h, 8:00–18:00 Caracas). El panel solo la muestra y avisa si se atrasa |
| Tarjetas del resumen enormes | Listaba todos los productos con poco stock | Máximo 5 por urgencia, contadores y botón «Ver inventario»; la grilla ya no estira las tarjetas |
| «Los cambios de Apariencia no se aplican» | La tienda estaba en plan Básico: cards, tema, tipografía, orden y textos son Premium y el panel los dejaba editar aunque la base los rechazaba | Esos controles salen bloqueados con ★ Premium y una nota; el básico ahora sí puede mostrar/ocultar secciones |
| Configuración de secciones | Acordeones sueltos; el banner tenía uno propio aunque estuviera oculto | «Secciones de la página»: cada una con engranaje ⚙ que abre SU configuración (portada, banner, categorías, colecciones, catálogo, ventajas, opiniones, sobre nosotros). Una sección oculta no ocupa lugar en el editor |

## Decisiones a revisar
- **Básico**: marca, portada, banner, Novedades/Ofertas y mostrar/ocultar secciones. **Premium**: orden, tema, cards, textos, ventajas, opiniones, sobre nosotros, otras colecciones, asistente.
- El asistente solo se muestra si la tienda es `pro`/`max` y está activado. Usa `gemini-2.5-flash` (cambia con `GEMINI_MODEL`). Límite: 20 mensajes cada 10 min por persona.
- Las tiendas que estaban en tasa «manual» pasan a «auto» al ejecutar la migración.
- El consumo del asistente se anota en `ai_usage` si hay `SUPABASE_SERVICE_ROLE_KEY` en el servidor.

## Verificado / no verificado
- ✔ 211 pruebas (clonado, asistente, tasa, secciones por plan, inventario…).
- ✔ SQL probado en Postgres 16 real: `upsert_official_rate` (reemplazo, salto, inválidos, permisos), bloqueo de tasa manual (un fallo real fue detectado y corregido: el trigger no debe ser `security definer`).
- ✔ Lista de secciones con engranaje revisada en Chromium (móvil oscuro): sin scroll horizontal.
- ✘ Los `.svelte`/`.astro` no se compilan aquí (solo revisé que los bloques y etiquetas estén balanceados). Si `pnpm dev` marca algún error, pégamelo.
- ✘ No probé la API de la tasa ni Gemini (sin acceso desde aquí): usa `--dry-run` y escribe al asistente una pregunta de prueba. Si la fuente cambia de formato, ajusta `RATE_SOURCE_URL`.
- ✘ En la vista previa, las listas de ventajas y opiniones (añadir/quitar) se ven al publicar; los textos se ven al instante.
