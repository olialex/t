# Superadmin + cambios en segundo plano

## Aplicar
```
unzip -o ~/Descargas/superadmin-y-cola.zip -d .
node --test "tests/*.test.ts"      # deben pasar todas (155)
pnpm dev
```
Probar sin Supabase: http://localhost:4321/admin/super → `super@demo.test` / `demo`.

## 1) Cambios en segundo plano (no más "saltos" de pantalla)
- Tú cambias algo → se ve al instante y entra a una **cola** (`src/lib/sync/outbox.ts`) que lo envía al servidor sin bloquear nada.
- 5 clics seguidos en el stock del mismo producto = **1** petición.
- Sin internet: el cambio sigue visible, se guarda en el navegador (sobrevive a recargar) y se envía al volver.
- Si el servidor dice que no (permiso, dato inválido): ese cambio sale de la cola, la fila vuelve a su valor real y se avisa. Los demás cambios no se tocan.
- Lo que hacen otras personas/dispositivos **no mueve tu pantalla**: se retiene y se mezcla con tu siguiente acción, al cambiar de pestaña o al pulsar "Actualizar". Interruptor en `src/admin/state.ts`: `HOLD = { products, orders, config }` (pon `false` para que un tipo se aplique en vivo).
- Crear producto: el id y el enlace los decide el panel al instante (el servidor confirma el mismo id; repetir no duplica).
- Indicador fijo arriba: "Todo guardado / Guardando… / Reintentando · N sin guardar / Sin conexión".

## 2) Panel de superadmin (`/admin/super`) — adaptado a TU base de datos
Usa tu esquema real: planes `basic | pro | max`, plan del asistente `ai_plan` (`off | basic | pro`), estados `active → suspended → archived`.
- Tiendas con búsqueda y filtros · **crear tienda** (dueño con rol `admin` y contraseña temporal para enviar por WhatsApp) · cambiar plan y asistente · suspender / reactivar (con motivo) · **archivar / restaurar** · **eliminar para siempre** (solo archivadas, escribiendo su dirección; usa tu `platform_delete_tenant`) · restablecer contraseña del dueño · historial.
- Cambiar plan, estado o nombre va directo a Supabase con tu política `tenants_write_superadmin`. La lista usa `super_list_tenants()`. Saber si eres superadmin usa tu `is_platform_admin()`.
- Suspendida/archivada: tu RLS ya oculta la tienda al público (404) y `create_order` ya rechaza pedidos de tiendas no activas. No hace falta middleware.
- Crear tienda y restablecer contraseña pasan por `/api/super/tenants` (servidor, clave de servicio) porque hay que crear el usuario en Auth.

## 3) Secretos
- **Local**: copia `.dev.vars.example` a `.dev.vars` y rellena `SUPABASE_SERVICE_ROLE_KEY` (y `PUBLIC_SUPABASE_URL`). El `.env` sigue con `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY`.
- **Cloudflare**: Settings → Variables and Secrets → crea `SUPABASE_SERVICE_ROLE_KEY` como *Secret* (y `PUBLIC_SUPABASE_URL`; las `PUBLIC_*` también se necesitan al hacer el build).
- Nunca pongas la clave de servicio con prefijo `PUBLIC_`.

## 4) Base de datos
Ejecuta UNA migración, sobre tu base actual: `supabase/migrations/20261204000000_superadmin_listo_web.sql`
(agrega `tenants.status_note`, el historial `platform_audit`, `super_list_tenants()` y `find_user_id_by_email()`; no toca nada tuyo).
Después, solo si aún no eres superadmin: `insert into public.platform_admins (user_id) select id from auth.users where email = 'tu-correo' on conflict do nothing;`

## Límites conocidos
- Los `.svelte`/`.astro` no se pudieron compilar aquí; la lógica sí está probada (155 pruebas) y el diseño se revisó en Chromium con el CSS real.
- Supabase no se ha probado contra una base real.
- Falta adaptar el PANEL DE TIENDA y la tienda pública a tu esquema (productos, ofertas, tasa del dólar, tema/contenido en `tenant_settings`…). Es el siguiente paso.
