-- Biblioteca de iconos SVG de la plataforma.
--  · La sube (y borra) SOLO el super admin.
--  · Cualquiera puede leerla (la tienda pública los dibuja).
-- El panel y la tienda vuelven a limpiar el SVG al usarlo; aquí la base pone un segundo candado.
-- Se puede ejecutar varias veces.

create table if not exists public.platform_icons (
  slug       text primary key check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name       text not null check (char_length(name) between 1 and 60),
  svg        text not null check (
                char_length(svg) <= 20000
                and svg ~* '^<svg[ >]'
                and svg !~* '<script|<foreignobject|<iframe|<image|<use|<style|javascript:|data:|on[a-z]+\s*=|href\s*='
             ),
  created_at timestamptz not null default now()
);

alter table public.platform_icons enable row level security;

drop policy if exists platform_icons_read on public.platform_icons;
create policy platform_icons_read on public.platform_icons for select to anon, authenticated using (true);

drop policy if exists platform_icons_write on public.platform_icons;
create policy platform_icons_write on public.platform_icons for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

grant select on public.platform_icons to anon, authenticated;
grant insert, update, delete on public.platform_icons to authenticated;
