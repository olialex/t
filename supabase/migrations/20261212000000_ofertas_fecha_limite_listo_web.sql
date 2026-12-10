-- =========================================================
-- Soporte de fecha límite de ofertas (offer_ends_at) en save_products.
-- Actualiza public.save_products para aceptar y guardar offer_ends_at (timestamptz).
-- =========================================================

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
