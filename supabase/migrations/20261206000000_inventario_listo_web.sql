-- Inventario preventivo: cuando un pedido pasa a «completado» se descuenta del stock físico.
-- Hasta ahora create_order solo validaba que lo pedido no superara el stock y nada lo restaba después.
-- Solo productos con control de stock (stock no nulo). Queda anotado en stock_movements ("Pedido ABC123").
-- «completado» es un estado final (ya no se puede cancelar), así que el descuento ocurre una sola vez.
-- Se puede ejecutar varias veces sin problema.

create or replace function public.orders_deduct_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_old integer;
  v_new integer;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    for r in
      select i.product_id, sum(i.quantity)::integer as qty
      from public.order_items i
      where i.order_id = new.id and i.product_id is not null
      group by i.product_id
    loop
      select stock into v_old from public.products
      where id = r.product_id and tenant_id = new.tenant_id for update;
      if found and v_old is not null then
        v_new := greatest(v_old - r.qty, 0);
        update public.products set stock = v_new where id = r.product_id and tenant_id = new.tenant_id;
        insert into public.stock_movements (tenant_id, product_id, user_id, old_stock, new_stock, reason)
        values (new.tenant_id, r.product_id, (select auth.uid()), v_old, v_new, left('Pedido ' || coalesce(new.public_code, ''), 80));
      end if;
    end loop;
  end if;
  return null;
end;
$$;

revoke all on function public.orders_deduct_stock() from public, anon, authenticated;

drop trigger if exists orders_deduct_stock on public.orders;
create trigger orders_deduct_stock
  after update of status on public.orders
  for each row execute function public.orders_deduct_stock();
