-- NOTA (ajustes-12): las funciones save_products y tenant_settings_plan_guard de este archivo ya están en su VERSIÓN FINAL
-- (con offer_ends_at y sin bloquear «sections»), así que volver a ejecutar este archivo ya no deshace las migraciones 20261208 y 20261212.
-- =========================================================
-- Panel de tienda + tienda pública de "listo web" sobre TU esquema.
-- Solo agrega lo que falta; no cambia ni borra nada tuyo. Se puede ejecutar varias veces.
--   1. save_products      -> guarda 1 o muchos productos (con imágenes) de una vez. Lo usan el editor, la edición en lote y el importador CSV.
--   2. expire_offers_due  -> termina las ofertas vencidas (la tienda pública la llama; tu expire_offers solo la puede llamar un usuario con sesión).
--   3. Política pública de product_collections (para mostrar las colecciones en la tienda).
--   4. create_order_public -> crea el pedido con TU create_order y conserva el código corto que ya vio el cliente en WhatsApp.
--   5. Guardia de plan en tenant_settings (un plan basic no puede guardar personalización premium aunque manipule la petición).
--   6. Realtime para products, orders y tenant_settings (si aún no estaban).
--   7. El bucket store-assets también acepta JPEG (imagen para compartir en redes).
-- =========================================================

-- ---------- 1. Guardar productos (SECURITY INVOKER: tus políticas RLS siguen decidiendo quién puede) ----------
create or replace function public.save_products(p_tenant_id uuid, p_rows jsonb)
returns integer
language plpgsql
set search_path = public
as $$
declare
  n integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'ITEMS_INVALIDOS';
  end if;

  -- Evita que products_offer_guard reinterprete el precio como "precio normal" (aquí ya viene calculado).
  perform set_config('listo.offer_op', '1', true);

  insert into public.products as p (
    id, tenant_id, category_id, name, slug, description,
    price_usd, regular_price_usd, offer_percent, offer_ends_at, stock, is_active, attributes, sort_order
  )
  select r.id, p_tenant_id, r.category_id, r.name, r.slug, coalesce(r.description, ''),
         r.price_usd, r.regular_price_usd, r.offer_percent,
         case when r.regular_price_usd is null then null else r.offer_ends_at end,
         r.stock,
         coalesce(r.is_active, true), coalesce(r.attributes, '{}'::jsonb), coalesce(r.sort_order, 0)
  from jsonb_to_recordset(p_rows) as r(
    id uuid, category_id uuid, name text, slug text, description text,
    price_usd numeric, regular_price_usd numeric, offer_percent smallint, offer_ends_at timestamptz, stock integer,
    is_active boolean, attributes jsonb, sort_order integer
  )
  on conflict (id) do update set
    category_id = excluded.category_id,
    name = excluded.name,
    slug = excluded.slug,
    description = excluded.description,
    price_usd = excluded.price_usd,
    regular_price_usd = excluded.regular_price_usd,
    offer_percent = excluded.offer_percent,
    offer_ends_at = case when excluded.regular_price_usd is null then null else excluded.offer_ends_at end,
    stock = excluded.stock,
    is_active = excluded.is_active,
    attributes = excluded.attributes,
    sort_order = excluded.sort_order
  where p.tenant_id = p_tenant_id;   -- nunca toca un producto de otra tienda
  get diagnostics n = row_count;

  -- Imágenes: se reemplazan las de estos productos por las que llegan (en el orden recibido).
  delete from public.product_images pi
  where pi.tenant_id = p_tenant_id
    and pi.product_id in (select x.id from jsonb_to_recordset(p_rows) as x(id uuid));

  insert into public.product_images (tenant_id, product_id, path_full, path_thumb, sort_order, alt)
  select p_tenant_id, r.id,
         e.v ->> 'full',
         coalesce(nullif(e.v ->> 'thumb', ''), e.v ->> 'full'),
         (e.ord - 1)::integer,
         left(coalesce(e.v ->> 'alt', ''), 200)
  from jsonb_to_recordset(p_rows) as r(id uuid, images jsonb)
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(r.images) = 'array' then r.images else '[]'::jsonb end
  ) with ordinality as e(v, ord)
  where coalesce(e.v ->> 'full', '') <> ''
    and exists (select 1 from public.products q where q.id = r.id and q.tenant_id = p_tenant_id);

  perform set_config('listo.offer_op', '', true);
  return n;
end;
$$;
revoke all on function public.save_products(uuid, jsonb) from public, anon;
grant execute on function public.save_products(uuid, jsonb) to authenticated;

-- ---------- 2. Ofertas vencidas (cualquier visitante puede disparar esto; solo hace lo que ya correspondía) ----------
create index if not exists products_offer_ends_idx
  on public.products (offer_ends_at) where offer_ends_at is not null;

create or replace function public.expire_offers_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  perform set_config('listo.offer_op', '1', true);
  update public.products set
    price_usd = regular_price_usd, regular_price_usd = null, offer_percent = null, offer_ends_at = null
  where regular_price_usd is not null and offer_ends_at is not null and offer_ends_at <= now();
  get diagnostics n = row_count;
  perform set_config('listo.offer_op', '', true);
  return n;
end;
$$;
revoke all on function public.expire_offers_due() from public;
grant execute on function public.expire_offers_due() to anon, authenticated, service_role;

-- ---------- 3. La tienda pública necesita saber qué productos tiene cada colección ----------
drop policy if exists "product_collections_public_read" on public.product_collections;
create policy "product_collections_public_read"
  on public.product_collections for select
  to anon, authenticated
  using (public.collections_tenant_active(tenant_id));

-- ---------- 4. Pedido desde la tienda, conservando el código que el cliente ya recibió por WhatsApp ----------
create or replace function public.create_order_public(
  p_tenant_slug text,
  p_customer_name text,
  p_notes text,
  p_items jsonb,
  p_client_request_id uuid,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
  v_id uuid;
begin
  v_res := public.create_order(p_tenant_slug, p_customer_name, null, p_notes, p_items, p_client_request_id);
  v_id := (v_res ->> 'order_id')::uuid;

  -- Mismo código en WhatsApp y en el panel. Si por casualidad ya existe en esa tienda, se queda el de la base.
  if p_code ~ '^[A-Z0-9]{6}$' and coalesce((v_res ->> 'already_existed')::boolean, false) = false then
    begin
      update public.orders set public_code = p_code where id = v_id;
      v_res := v_res || jsonb_build_object('public_code', p_code);
    exception when unique_violation then
      null;
    end;
  end if;
  return v_res;
end;
$$;
revoke all on function public.create_order_public(text, text, text, jsonb, uuid, text) from public;
grant execute on function public.create_order_public(text, text, text, jsonb, uuid, text) to anon, authenticated;

-- ---------- 5. Guardia de plan: basic solo cambia branding y ajustes (puede mostrar/ocultar secciones del inicio) ----------
create or replace function public.tenant_settings_plan_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan text;
  k text;
begin
  if (select auth.uid()) is null or public.is_platform_admin() then
    return new;
  end if;
  select t.plan into v_plan from public.tenants t where t.id = new.tenant_id;
  if v_plan is distinct from 'basic' then
    return new;
  end if;

  if (new.theme - 'accent') is distinct from (old.theme - 'accent') then
    raise exception 'Esa personalización es del plan premium' using errcode = '42501';
  end if;
  foreach k in array array['nav', 'about', 'highlights', 'testimonials', 'catalog', 'footer', 'assistant'] loop
    if (new.content -> k) is distinct from (old.content -> k) then
      raise exception 'Esa personalización es del plan premium' using errcode = '42501';
    end if;
  end loop;
  if (new.content #> '{home,collectionIds}') is distinct from (old.content #> '{home,collectionIds}') then
    raise exception 'Elegir colecciones es del plan premium' using errcode = '42501';
  end if;
  if new.ai_info is distinct from old.ai_info then
    raise exception 'El asistente es del plan premium' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists tenant_settings_plan_guard on public.tenant_settings;
create trigger tenant_settings_plan_guard
  before update on public.tenant_settings
  for each row execute function public.tenant_settings_plan_guard();

-- ---------- 6. Tiempo real ----------
do $$
declare t text;
begin
  foreach t in array array['products', 'orders', 'tenant_settings'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- 7. Imagen para compartir (Open Graph): JPEG en store-assets ----------
-- Si el bucket no tiene lista de tipos (allowed_mime_types es null) ya acepta todo y no se cambia nada.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'image/jpeg')
where id = 'store-assets'
  and allowed_mime_types is not null
  and not ('image/jpeg' = any (allowed_mime_types));
