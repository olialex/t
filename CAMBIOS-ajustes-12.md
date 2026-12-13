# Ajustes 12 — fusión de tu repo, fotos duplicadas y auditoría RLS

## Qué pasó con los ajustes que "volvieron"
El commit `3a5200d` ("cambios generales") lo hizo otra herramienta (AI Studio) partiendo de una copia **vieja** (commit `822918a`) y sobrescribió archivos. Por eso desaparecieron: editores de Opciones/Especificaciones, menú agrupado, combos «Completa tu compra», flechas con reveal en móvil, tabla de teléfonos, redes del footer, páginas a dos columnas, etc. Además creó versiones paralelas de cosas que ya existían (menú agrupado, tema claro/oscuro, vista de colecciones).

## Qué hice
1. **Fusioné** (3 vías) mis ajustes 7–11 sobre tu HEAD. Resolví 40+ conflictos a mano.
2. **Conservé lo nuevo tuyo**: HeroSlider, filtro de precio, búsqueda, merchandising de colecciones, asistente IA del admin, ofertas con fecha límite, barra inferior y cajón móvil, nuevo pipeline de fotos con IA.
3. **Unifiqué duplicados**: un solo menú agrupado, un solo sistema de tema (auto/claro/oscuro, gris carbón), una sola vista de colecciones (tarjetas + merchandising).
4. **Fotos duplicadas**: nuevo `src/lib/image-registry.ts` (huella SHA-256 compartida). «Añadir fotos» y el Asistente IA ya no suben la misma foto dos veces, y si quitas una foto puedes volver a subirla. Pruebas en `tests/image-registry.test.ts`.
5. **Supabase/RLS**: ver abajo.
6. `.gitignore`: ignora `.aistudio/` y `.tempmediaStorage/` (hay 207 archivos de basura ya subidos: bórralos con `git rm -r --cached .tempmediaStorage .aistudio`).

## Auditoría RLS (probada en Postgres 16 local con un esquema base simulado)
Las 9 migraciones corren limpias y son idempotentes. Comprobado:
- Un admin de la tienda A **no** puede editar ajustes de B ni guardar productos en B (`save_products` es SECURITY INVOKER y respeta RLS; un id ajeno actualiza 0 filas).
- Plan básico: puede ocultar secciones, no puede cambiar `nav`; modo de tasa «manual» se corrige solo a «auto».
- `anon` NO puede ejecutar `save_products`, `super_list_tenants`, `upsert_official_rate`, `ai_photo_bump`, `find_user_id_by_email`.
- Iconos SVG: se rechaza `onload=`; los SVG normales pasan. Solo el superadmin escribe iconos/fuentes.
- Completar un pedido descuenta stock una sola vez. El cambio de plan queda en `platform_audit`.

**Problemas reales encontrados y corregidos**
- **Re-ejecutar `20261205` deshacía `20261208` y `20261212`** (volvía a bloquear «sections» y `save_products` perdía `offer_ends_at`). Ahora `20261205` ya trae las versiones finales.
- **`supabase/panel.sql`** (plantilla vieja con roles owner/superadmin) reemplazaría `is_member()` y duplicaría políticas. Quedó marcado como OBSOLETO, sin SQL ejecutable.

**Para verificar tú** (no tengo acceso a tu base): ejecuta `supabase/auditoria-rls.sql` en el SQL Editor; son 11 consultas de solo lectura y cada una dice qué resultado esperar. Mi esquema base fue simulado: tus tablas base (`tenants`, `products`, `create_order`, `products_offer_guard`…) no están en el repo, así que no pude probar esas partes.

**Observaciones (no cambié nada)**
- `create_order_public` y `expire_offers_due` son llamables por visitantes: considera límite de frecuencia en Cloudflare.
- Si un superadmin devuelve un pedido de «completado» a otro estado y lo completa otra vez, el stock se descontaría de nuevo (depende de tu trigger base que lo impida).

## Instalar
```
unzip -o ajustes-12.zip -d .
pnpm install
pnpm test
```
Pendiente aparte: la migración de sucursales (ajustes-6) sigue sin instalar.

## 12b (corrección)
- **Error `Identifier 'fileDigest' has already been declared`** en PhotoAssist: tu versión ya traía su propia `fileDigest`; quité la copia local y usa la compartida de `image-registry.ts`.
- **Flechas de los sliders** (hero, colecciones, categorías, galerías): sin círculo ni color de acento; solo el símbolo, más grande (38–40 px), con sombra suave sobre fotos y color de texto sobre fondo de página. Siguen apareciendo al tocar en móvil.
