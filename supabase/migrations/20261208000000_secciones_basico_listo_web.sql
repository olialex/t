-- Plan básico: puede mostrar u ocultar secciones de la página de inicio (el orden lo vigila el panel).
-- Se vuelve a definir la guardia de plan SIN «sections» en la lista de claves premium. Se puede ejecutar varias veces.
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
