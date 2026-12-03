-- Panel de superadmin de listo-web (/admin/super) sobre TU base de datos actual.
-- Solo agrega lo que falta; NO toca tus tablas ni funciones existentes. Se puede ejecutar varias veces.
-- Ya lo tienes (no se repite aquí): tenants (plan, ai_plan, status), tenant_members (admin/staff), platform_admins,
-- is_platform_admin(), _platform_guard(), platform_delete_tenant(), exchange_rates y la política tenants_write_superadmin
-- (con ella el superadmin cambia plan, estado y nombre directamente).

-- 1) Motivo de la suspensión / archivo (solo lo ve el superadmin y el equipo de la tienda)
alter table public.tenants add column if not exists status_note text;

-- 2) Historial de cambios (quién cambió qué y cuándo). Lo llenan un trigger y el servidor; solo lo lee el superadmin.
create table if not exists public.platform_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  actor_email text,
  tenant_id   uuid,
  tenant_slug text,
  action      text not null,
  detail      jsonb not null default '{}'::jsonb
);
create index if not exists platform_audit_at_idx on public.platform_audit (at desc);
alter table public.platform_audit enable row level security;
drop policy if exists "platform_audit_select_superadmin" on public.platform_audit;
create policy "platform_audit_select_superadmin"
  on public.platform_audit for select to authenticated
  using (public.is_platform_admin());

create or replace function public.audit_tenant_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
begin
  if v_uid is null then return new; end if;            -- cambios del servidor: los registra la API
  if not public.is_platform_admin() then return new; end if;
  select u.email::text into v_email from auth.users u where u.id = v_uid;

  if new.plan is distinct from old.plan then
    insert into public.platform_audit (actor, actor_email, tenant_id, tenant_slug, action, detail)
    values (v_uid, v_email, new.id, new.slug, 'tenant.plan', jsonb_build_object('from', old.plan, 'to', new.plan));
  end if;
  if new.ai_plan is distinct from old.ai_plan then
    insert into public.platform_audit (actor, actor_email, tenant_id, tenant_slug, action, detail)
    values (v_uid, v_email, new.id, new.slug, 'tenant.ai_plan', jsonb_build_object('from', old.ai_plan, 'to', new.ai_plan));
  end if;
  if new.status is distinct from old.status then
    insert into public.platform_audit (actor, actor_email, tenant_id, tenant_slug, action, detail)
    values (v_uid, v_email, new.id, new.slug,
            case new.status when 'suspended' then 'tenant.suspend' when 'archived' then 'tenant.archive' else 'tenant.reactivate' end,
            jsonb_build_object('reason', new.status_note));
  end if;
  if new.name is distinct from old.name then
    insert into public.platform_audit (actor, actor_email, tenant_id, tenant_slug, action, detail)
    values (v_uid, v_email, new.id, new.slug, 'tenant.rename', jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  return new;
end;
$$;
revoke execute on function public.audit_tenant_changes() from public, anon, authenticated;

drop trigger if exists tenants_audit on public.tenants;
create trigger tenants_audit after update on public.tenants
  for each row execute function public.audit_tenant_changes();

-- 3) Lista de tiendas para el panel (como platform_list_tenants, con pedidos de 30 días, motivo y fecha de cambio)
create or replace function public.super_list_tenants()
returns table (
  id uuid, slug text, name text, status text, status_note text, plan text, ai_plan text,
  created_at timestamptz, updated_at timestamptz, owner_email text,
  products int, orders_30d int, members int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public._platform_guard();
  return query
  select t.id, t.slug, t.name, t.status, t.status_note, t.plan, t.ai_plan, t.created_at, t.updated_at,
    (select u.email::text from public.tenant_members m join auth.users u on u.id = m.user_id
      where m.tenant_id = t.id and m.role = 'admin' and m.status = 'active' order by m.created_at limit 1),
    (select count(*)::int from public.products p where p.tenant_id = t.id),
    (select count(*)::int from public.orders o where o.tenant_id = t.id and o.created_at > now() - interval '30 days'),
    (select count(*)::int from public.tenant_members m where m.tenant_id = t.id and m.status = 'active')
  from public.tenants t
  order by t.created_at desc;
end;
$$;
revoke all on function public.super_list_tenants() from public, anon;
grant execute on function public.super_list_tenants() to authenticated;

-- 4) SOLO para el servidor (clave de servicio): buscar una cuenta por correo al crear una tienda.
create or replace function public.find_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u where lower(u.email) = lower(trim(p_email)) limit 1;
$$;
revoke all on function public.find_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.find_user_id_by_email(text) to service_role;

-- 5) Tu usuario superadmin (si aún no lo tienes). Cambia el correo; la cuenta debe existir en Authentication > Users:
-- insert into public.platform_admins (user_id) select id from auth.users where email = 'tu-correo@ejemplo.com' on conflict do nothing;
