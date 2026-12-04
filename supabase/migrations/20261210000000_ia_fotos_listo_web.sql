-- Cupo mensual de «producto desde fotos con IA» por tienda.
-- Solo lo usa el servidor (clave de servicio); nadie lo toca desde el navegador. Se puede ejecutar varias veces.
-- Los límites por plan están en el código (src/lib/ai/product-photo.ts): basic 100 productos · pro 300 productos y 100 fotos.

create table if not exists public.ai_photo_usage (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  month     date not null,
  scans     integer not null default 0 check (scans >= 0),
  images    integer not null default 0 check (images >= 0),
  primary key (tenant_id, month)
);
alter table public.ai_photo_usage enable row level security; -- sin políticas: solo la clave de servicio entra

-- El mes cuenta en hora de Venezuela.
create or replace function public.ai_photo_usage_get(p_tenant uuid)
returns table (scans integer, images integer)
language sql stable security definer set search_path = public as $$
  select coalesce(u.scans, 0), coalesce(u.images, 0)
  from (select 1) x
  left join public.ai_photo_usage u
    on u.tenant_id = p_tenant and u.month = date_trunc('month', now() at time zone 'America/Caracas')::date;
$$;

create or replace function public.ai_photo_bump(p_tenant uuid, p_images integer default 0)
returns void
language sql security definer set search_path = public as $$
  insert into public.ai_photo_usage (tenant_id, month, scans, images)
  values (p_tenant, date_trunc('month', now() at time zone 'America/Caracas')::date, 1, greatest(p_images, 0))
  on conflict (tenant_id, month)
  do update set scans = public.ai_photo_usage.scans + 1, images = public.ai_photo_usage.images + greatest(p_images, 0);
$$;

revoke all on function public.ai_photo_usage_get(uuid) from public, anon, authenticated;
revoke all on function public.ai_photo_bump(uuid, integer) from public, anon, authenticated;
grant execute on function public.ai_photo_usage_get(uuid) to service_role;
grant execute on function public.ai_photo_bump(uuid, integer) to service_role;
