-- =====================================================================
-- AUDITORÍA RLS (solo lectura) — pégala en Supabase > SQL Editor y revisa cada resultado.
-- No cambia nada. Cada bloque dice qué debería salir.
-- =====================================================================

-- 1) Tablas de public SIN RLS activo. Debe salir VACÍO (o solo tablas que de verdad son públicas).
select c.relname as tabla
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 1;

-- 2) Tablas con RLS pero SIN ninguna política (nadie puede leer/escribir salvo la clave de servicio).
--    Esperado: solo ai_photo_usage.
select c.relname as tabla
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
order by 1;

-- 3) Políticas de ESCRITURA abiertas a todos (using/with check = true) para anon o public. Debe salir VACÍO.
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname in ('public', 'storage')
  and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  and (coalesce(qual, '') in ('true', '(true)') or coalesce(with_check, '') in ('true', '(true)'))
order by 1, 2;

-- 4) Políticas de LECTURA para anon: confirma que cada una limita por tienda activa / is_active.
select tablename, policyname, qual
from pg_policies
where schemaname = 'public' and cmd in ('SELECT', 'ALL') and ('anon' = any (roles) or 'public' = any (roles))
order by 1, 2;

-- 5) Políticas duplicadas (mismo comando y rol en la misma tabla): no rompen, pero conviene unificarlas.
select tablename, cmd, roles, count(*) as cuantas, array_agg(policyname) as nombres
from pg_policies
where schemaname = 'public' and permissive = 'PERMISSIVE'
group by tablename, cmd, roles
having count(*) > 1
order by 1, 2;

-- 6) Funciones SECURITY DEFINER sin search_path fijo (riesgo de suplantación). Debe salir VACÍO.
select p.oid::regprocedure as funcion
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')
order by 1;

-- 7) Funciones que anon PUEDE ejecutar. Esperado solo: create_order, create_order_public, expire_offers_due,
--    get_effective_rate y las que lee la tienda pública. Si aparece save_products, super_*, upsert_*, ai_*, find_user_*: ERROR.
select p.oid::regprocedure as funcion, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
  and p.prokind = 'f'
order by 1;

-- 8) Políticas de storage por bucket (cada bucket debe limitar escritura a la carpeta de la tienda o al superadmin).
select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
order by 1;

-- 9) Triggers de seguridad presentes (deben aparecer todos).
select event_object_table as tabla, trigger_name
from information_schema.triggers
where trigger_schema = 'public'
  and trigger_name in ('tenants_audit', 'tenant_settings_plan_guard', 'tenant_settings_rate_guard', 'orders_deduct_stock', 'products_offer_guard')
group by 1, 2 order by 1, 2;

-- 10) ¿La guardia de plan sigue en su versión final? («sections» NO debe estar bloqueada; offer_ends_at sí soportado)
select (select position('''sections''' in prosrc) = 0 from pg_proc where proname = 'tenant_settings_plan_guard') as sections_libre_en_basic,
       (select position('r.offer_ends_at' in prosrc) > 0 from pg_proc where proname = 'save_products') as save_products_con_fecha_limite;

-- 11) is_member / has_role (por si alguien ejecutó la plantilla vieja panel.sql): deben mencionar status = 'active'.
select proname, position('active' in prosrc) > 0 as exige_miembro_activo
from pg_proc where proname in ('is_member', 'has_role') and pronamespace = 'public'::regnamespace;
