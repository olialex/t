-- =====================================================================
-- PANEL DE GESTIÓN — PLANTILLA SQL (AJÚSTALA A TU ESQUEMA REAL)
-- Ejecútala en Supabase > SQL Editor. Es un ejemplo: los nombres de tablas
-- y columnas son supuestos. Revísala antes de usarla en producción.
-- =====================================================================

-- 1) Plan y configuración por comercio
alter table tenants add column if not exists plan text not null default 'basic' check (plan in ('basic','premium'));
alter table tenants add column if not exists config jsonb not null default '{}'::jsonb;

-- 2) Miembros y roles (superadmin / owner / staff)
create table if not exists tenant_members (
  tenant_id uuid references tenants(id) on delete cascade,
  user_id   uuid references auth.users(id) on delete cascade,
  role      text not null check (role in ('superadmin','owner','staff')),
  primary key (tenant_id, user_id)
);
alter table tenant_members enable row level security;
create policy "ver mi membresía" on tenant_members for select using (user_id = auth.uid());

-- Funciones de ayuda para las políticas
create or replace function is_member(t uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from tenant_members where tenant_id = t and user_id = auth.uid());
$$;
create or replace function has_role(t uuid, roles text[]) returns boolean language sql stable security definer as $$
  select exists (select 1 from tenant_members where tenant_id = t and user_id = auth.uid() and role = any(roles));
$$;

-- 3) Productos: todos los miembros editan; solo owner/superadmin borran
alter table products enable row level security;
create policy "miembros ven productos" on products for select using (is_member(tenant_id));
create policy "miembros editan productos" on products for update using (is_member(tenant_id));
create policy "miembros crean productos" on products for insert with check (is_member(tenant_id));
create policy "owner borra productos" on products for delete using (has_role(tenant_id, array['owner','superadmin']));

-- Enlaces anteriores (redirección 301) y SEO / Open Graph por producto
alter table products add column if not exists previous_slugs text[] not null default '{}';
alter table products add column if not exists seo jsonb;
create index if not exists products_slug_idx on products (tenant_id, slug);

-- Marca de tiempo automática (el panel la usa para ignorar cambios viejos en tiempo real)
alter table products add column if not exists updated_at timestamptz not null default now();
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists products_touch on products;
create trigger products_touch before update on products for each row execute function touch_updated_at();

-- 4) Pedidos: todos los miembros los ven y cambian su estado
alter table orders enable row level security;
create policy "miembros ven pedidos" on orders for select using (is_member(tenant_id));
create policy "miembros actualizan pedidos" on orders for update using (is_member(tenant_id));

-- 5) Configuración de la tienda: solo owner/superadmin, y el PLAN se aplica aquí
create policy "owner edita comercio" on tenants for update using (has_role(id, array['owner','superadmin']));

create or replace function enforce_plan_on_config() returns trigger language plpgsql as $$
begin
  -- Plan básico: no puede cambiar lo premium (asistente ni personalización detallada).
  if new.plan = 'basic' and new.config is distinct from old.config then
    if (new.config->'assistant') is distinct from (old.config->'assistant')
       or (new.config->'sections') is distinct from (old.config->'sections')
       or (new.config->'nav') is distinct from (old.config->'nav')
       or (new.config->'about') is distinct from (old.config->'about')
       or (new.config->'highlights') is distinct from (old.config->'highlights')
       or (new.config->'testimonials') is distinct from (old.config->'testimonials')
       or (new.config->'footer') is distinct from (old.config->'footer')
       or (new.config->'catalog') is distinct from (old.config->'catalog')
       -- Elegir otras colecciones para el inicio y el diseño de las cards son premium (Novedades/Ofertas sí se pueden ocultar)
       or coalesce(new.config->'home'->'collectionIds', '[]'::jsonb) is distinct from coalesce(old.config->'home'->'collectionIds', '[]'::jsonb)
       or coalesce(new.config->'theme'->'cardStyle', '"classic"'::jsonb) is distinct from coalesce(old.config->'theme'->'cardStyle', '"classic"'::jsonb) then
      raise exception 'Tu plan no incluye esta personalización' using errcode = '42501';
    end if;
  end if;
  -- Nadie desde el panel cambia el plan (se cambia desde el dashboard de Supabase)
  if new.plan is distinct from old.plan and auth.uid() is not null then
    raise exception 'El plan no se cambia desde el panel' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists tenants_plan_guard on tenants;
create trigger tenants_plan_guard before update on tenants for each row execute function enforce_plan_on_config();

-- 6) Tiempo real: publicar las tablas que el panel escucha
alter publication supabase_realtime add table products, orders, tenants;

-- 7) Imágenes: bucket público de lectura; escritura solo en la carpeta del comercio
insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true) on conflict do nothing;
create policy "miembros suben imágenes" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and is_member(((storage.foldername(name))[1])::uuid));

-- 8) Páginas propias de categorías y colecciones de temporada (AJUSTAR a tus tablas reales)
alter table categories  add column if not exists slug text;                 -- /catalogo/<slug>; si es null se usa el id
alter table collections add column if not exists starts_at date;            -- colección de temporada: desde
alter table collections add column if not exists ends_at   date;            -- colección de temporada: hasta
-- products.created_at ya existe en la mayoría de tablas: alimenta «Novedades».
