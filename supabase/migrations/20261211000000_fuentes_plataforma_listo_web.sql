-- Biblioteca de fuentes de la plataforma (cargadas por Superadmin, usadas por las tiendas hasta 2 por página).
--  · La crea y gestiona SOLO el super admin (is_platform_admin()).
--  · Cualquier visitante o tienda pública puede leerla.
-- Se puede ejecutar varias veces.

create table if not exists public.platform_fonts (
  id         text primary key check (id ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  name       text not null check (char_length(name) between 1 and 60),
  family     text not null check (family ~ '^[a-zA-Z0-9][a-zA-Z0-9\s\-]{0,58}[a-zA-Z0-9]$'),
  category   text not null check (category in ('sans', 'serif', 'display', 'mono')),
  source     text not null check (source in ('google', 'file')),
  url        text not null check (char_length(url) between 1 and 2048 and url ~* '^https://'),
  format     text check (format is null or format in ('woff2', 'woff', 'truetype', 'opentype')),
  created_at timestamptz not null default now()
);

alter table public.platform_fonts enable row level security;

drop policy if exists platform_fonts_read on public.platform_fonts;
create policy platform_fonts_read on public.platform_fonts for select to anon, authenticated using (true);

drop policy if exists platform_fonts_write on public.platform_fonts;
create policy platform_fonts_write on public.platform_fonts for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

grant select on public.platform_fonts to anon, authenticated;
grant insert, update, delete on public.platform_fonts to authenticated;

-- Bucket público para archivos de fuentes (.woff2, .woff, .ttf, .otf), máx 2 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'platform-fonts',
  'platform-fonts',
  true,
  2097152,
  array[
    'font/woff2',
    'font/woff',
    'font/ttf',
    'font/otf',
    'application/font-woff',
    'application/font-woff2',
    'application/x-font-ttf',
    'application/vnd.ms-opentype',
    'application/octet-stream'
  ]
)
on conflict (id) do nothing;

drop policy if exists platform_fonts_bucket_read on storage.objects;
create policy platform_fonts_bucket_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'platform-fonts');

drop policy if exists platform_fonts_bucket_write on storage.objects;
create policy platform_fonts_bucket_write on storage.objects for all to authenticated
  using (bucket_id = 'platform-fonts' and public.is_platform_admin())
  with check (bucket_id = 'platform-fonts' and public.is_platform_admin());

-- Fuentes iniciales curadas (Google Fonts)
insert into public.platform_fonts (id, name, family, category, source, url) values
  ('plus-jakarta-sans', 'Plus Jakarta Sans', 'Plus Jakarta Sans', 'sans', 'google', 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap'),
  ('dm-sans', 'DM Sans', 'DM Sans', 'sans', 'google', 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap'),
  ('inter', 'Inter', 'Inter', 'sans', 'google', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'),
  ('outfit', 'Outfit', 'Outfit', 'display', 'google', 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap'),
  ('space-grotesk', 'Space Grotesk', 'Space Grotesk', 'display', 'google', 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700;800&display=swap'),
  ('playfair-display', 'Playfair Display', 'Playfair Display', 'serif', 'google', 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;600;700;800&display=swap'),
  ('fraunces', 'Fraunces', 'Fraunces', 'serif', 'google', 'https://fonts.googleapis.com/css2?family=Fraunces:wght@400;500;600;700;800&display=swap'),
  ('lora', 'Lora', 'Lora', 'serif', 'google', 'https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600;700;800&display=swap')
on conflict (id) do nothing;
