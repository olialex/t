<script lang="ts">
  import { canMove, countByStatus, filterOrders, itemCount, NEXT_STATUSES, STATUS_LABEL, type OrderFilter } from '../../lib/orders-admin.ts';
  import { formatPrice } from '../../lib/format.ts';
  import { config, orders, setOrderStatus } from '../state.ts';
  import Sheet from './Sheet.svelte';

  let filter = $state<OrderFilter>('open');
  let query = $state('');
  let openId = $state<string | null>(null);
  let sheetOpen = $state(false);

  const list = $derived(filterOrders($orders, filter, query));
  const counts = $derived(countByStatus($orders));
  const current = $derived($orders.find((o) => o.id === openId));
  const money = (n: number) => ($config ? formatPrice(n, $config.money) : String(n));
  const when = (iso: string) => new Date(iso).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const tone = (s: string) => (s === 'pending' ? 'warn' : s === 'cancelled' ? 'bad' : s === 'completed' || s === 'paid' ? 'ok' : 'accent');
  const FILTERS: [OrderFilter, string][] = [['open', 'Por atender'], ['all', 'Todos'], ['pending', 'Pendientes'], ['confirmed', 'Confirmados'], ['paid', 'Pagados'], ['completed', 'Completados'], ['cancelled', 'Cancelados']];
  const show = (id: string) => { openId = id; sheetOpen = true; };
  const ACTION: Record<string, string> = { confirmed: 'Confirmar', paid: 'Marcar pagado', completed: 'Marcar entregado', cancelled: 'Cancelar pedido' };
</script>

<div class="row" style="margin-bottom:12px">
  <label class="sr-only" for="oq">Buscar pedido</label>
  <input id="oq" type="search" placeholder="Buscar por código o cliente…" bind:value={query} style="max-width:320px" />
</div>
<div class="pill-tabs" role="group" aria-label="Filtrar pedidos" style="margin-bottom:12px">
  {#each FILTERS as [id, label]}
    <button type="button" class="pill" aria-pressed={filter === id} onclick={() => (filter = id)}>{label} · {counts[id]}</button>
  {/each}
</div>

{#if list.length === 0}
  <div class="card empty"><p>No hay pedidos en esta vista.</p><p class="small">Cuando un cliente termine su compra por WhatsApp, aparecerá aquí al instante.</p></div>
{:else}
  <div class="grid">
    {#each list as o (o.id)}
      <button type="button" class="card" style="text-align:left;cursor:pointer;width:100%" onclick={() => show(o.id)} aria-label={`Pedido ${o.code} de ${o.customer}, ${STATUS_LABEL[o.status]}`}>
        <span class="row between">
          <b>#{o.code} · {o.customer}</b>
          <span class={`chip ${tone(o.status)}`}>{STATUS_LABEL[o.status]}</span>
        </span>
        <span class="row between small muted" style="margin-top:4px">
          <span>{itemCount(o)} artículo{itemCount(o) === 1 ? '' : 's'} · {o.fulfillment ?? 'Sin entrega indicada'}</span>
          <span><b style="color:var(--a-text)">{money(o.total)}</b> · {when(o.createdAt)}</span>
        </span>
      </button>
    {/each}
  </div>
{/if}

<Sheet bind:open={sheetOpen} title={current ? `Pedido #${current.code}` : 'Pedido'}>
  {#snippet children()}
    {#if current}
      <p class="row"><span class={`chip ${tone(current.status)}`}>{STATUS_LABEL[current.status]}</span><span class="muted small">{when(current.createdAt)}</span></p>
      <p><b>{current.customer}</b><br /><span class="muted">{current.fulfillment ?? 'Sin entrega indicada'}</span></p>
      {#if current.note}<p class="card small">{current.note}</p>{/if}
      <ul class="list">
        {#each current.items as it}
          <li>
            <span>{it.quantity} × {it.name}{#if Object.keys(it.selections).length}<br /><span class="small muted">{Object.entries(it.selections).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>{/if}</span>
            <b>{money(it.price * it.quantity)}</b>
          </li>
        {/each}
        <li><b>Total</b><b>{money(current.total)}</b></li>
      </ul>
      <h3 style="margin:16px 0 8px">Cambiar estado</h3>
      <div class="row">
        {#each NEXT_STATUSES[current.status].filter((s) => canMove(current.status, s)) as s}
          <button type="button" class={`btn sm ${s === 'cancelled' ? 'danger' : ''}`} onclick={() => setOrderStatus(current.id, s)}>{ACTION[s]}</button>
        {/each}
      </div>
    {:else}<p class="muted">Este pedido ya no existe.</p>{/if}
  {/snippet}
</Sheet>
