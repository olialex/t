-- Tasa oficial automática: ningún comercio puede escribir su propia tasa.
--  1) Las tiendas que estaban en modo «manual» pasan a «auto» (la tasa del día de exchange_rates).
--  2) Un trigger impide volver a poner «manual» a quien no sea superadmin ni el servidor (se corrige en silencio a «auto»).
--  3) upsert_official_rate(): la usa el proceso programado (service_role). Rechaza saltos raros respecto a la última tasa.
-- Se puede ejecutar varias veces.

update public.tenant_settings set rate_mode = 'auto', manual_rate = null where rate_mode = 'manual';

-- OJO: SIN «security definer». Dentro de una función definer, current_user sería el dueño de la función y el chequeo
-- de rol siempre pasaría. Así current_user es quien hace el UPDATE (authenticated, service_role, postgres…).
create or replace function public.tenant_settings_rate_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.rate_mode = 'manual'
     and current_user not in ('service_role', 'postgres', 'supabase_admin')
     and not coalesce(public.is_platform_admin(), false) then
    new.rate_mode := 'auto';
    new.manual_rate := null;
  end if;
  return new;
end;
$$;

drop trigger if exists tenant_settings_rate_guard on public.tenant_settings;
create trigger tenant_settings_rate_guard
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_rate_guard();

-- Guarda la tasa oficial de un día. Si ya hay una de ese origen y fecha, la reemplaza (se puede llamar varias veces al día).
-- Si la tasa difiere más de p_max_jump (25 % por defecto) de la última válida, se rechaza: casi seguro es un dato dañado.
create or replace function public.upsert_official_rate(
  p_source text,
  p_rate numeric,
  p_valid_date date,
  p_max_jump numeric default 0.25
)
returns public.exchange_rates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last numeric;
  v_row public.exchange_rates;
begin
  if p_source is null or length(trim(p_source)) = 0 then raise exception 'SOURCE_REQUIRED'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'RATE_INVALID'; end if;
  if p_valid_date is null or p_valid_date > (now() at time zone 'America/Caracas')::date + 7 then raise exception 'DATE_INVALID'; end if;

  select r.rate_bs_per_usd into v_last
  from public.exchange_rates r
  where r.is_valid and r.source = p_source and r.valid_date <> p_valid_date
  order by r.valid_date desc, r.fetched_at desc
  limit 1;

  if v_last is not null and abs(p_rate - v_last) / v_last > p_max_jump then
    raise exception 'RATE_JUMP: % -> % supera el %', v_last, p_rate, round(p_max_jump * 100) || ' %';
  end if;

  insert into public.exchange_rates (source, rate_bs_per_usd, valid_date, fetched_at, is_valid)
  values (trim(p_source), round(p_rate, 4), p_valid_date, now(), true)
  on conflict (source, valid_date)
  do update set rate_bs_per_usd = excluded.rate_bs_per_usd, fetched_at = now(), is_valid = true
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.upsert_official_rate(text, numeric, date, numeric) from public, anon, authenticated;
grant execute on function public.upsert_official_rate(text, numeric, date, numeric) to service_role;
