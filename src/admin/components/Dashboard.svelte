<script lang="ts">
  import Tip from './Tip.svelte';
  import { computeDashboard } from '../../lib/dashboard.ts';
  import { formatPrice } from '../../lib/format.ts';
  import { config, notify, orders, products, repo, saveConfig } from '../state.ts';
  import { parseRate, rateStatus, withRate } from '../../lib/rate.ts';
  import { buildInventory, STATE_LABEL } from '../../lib/inventory.ts';

  let { go }: { go: (tab: string) => void } = $props();

  const m = $derived(computeDashboard($orders, $products));
  const money = $derived($config?.money);
  const fmt = (n: number) => (money ? formatPrice(n, money) : String(n));
  const max = $derived(Math.max(1, ...m.days.map((d) => d.revenue)));
  // Aviso de tasa vieja con actualización en un clic (los precios en Bs dependen de ella).
  const rate = $derived($config ? rateStatus($config.money) : { state: 'off' as const });
  const rateNeeds = $derived(rate.state === 'stale' || rate.state === 'unknown');
  // Con Supabase la tasa es la oficial: no se escribe, solo se avisa si el proceso automático se atrasó.
  const official = $derived($repo?.mode === 'supabase');

  // Stock: resumen por urgencia (máximo 5 filas) en vez de una lista que crece sin límite.
  const SHOW = 5;
  const inv = $derived(
    buildInventory(
      $products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, stock: p.stock, active: p.active, price: p.price, leadTime: p.leadTime, createdAt: p.createdAt })),
      $orders.map((o) => ({ status: o.status, createdAt: o.createdAt, items: o.items.map((i) => ({ productId: i.productId, quantity: i.quantity, price: i.price })) })),
      $config?.inventory,
    ),
  );
  const risky = $derived(inv.rows.filter((r) => r.state === 'out' || r.state === 'critical' || r.state === 'prevent'));
  const urgentN = $derived(inv.counts.out + inv.counts.critical);
  let rateText = $state('');
  let rateBusy = $state(false);
  $effect(() => { if ($config?.money.secondary && rateText === '') rateText = String($config.money.secondary.rate); });
  async function updateRate() {
    const n = parseRate(rateText);
    if (n === null) return notify('Escribe una tasa válida, mayor que 0.', 'error');
    rateBusy = true;
    await saveConfig({ ...$config!, money: withRate($config!.money, n) });
    rateBusy = false;
  }
  const dayName = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es', { weekday: 'short' });
</script>

{#if official && rateNeeds}
  <section class="card rate-note" role="status" aria-labelledby="h-rate">
    <div>
      <h2 id="h-rate" style="margin:0 0 4px">La tasa oficial está atrasada</h2>
      <p class="small" style="margin:0">{rate.state === 'stale' ? `Lleva ${rate.days} días sin actualizarse.` : 'No hay una tasa registrada.'} Se actualiza sola cada día hábil; los precios en Bs pueden estar desfasados. Si sigue así, avisa al administrador de la plataforma.</p>
    </div>
  </section>
{:else if rateNeeds}
  <section class="card rate-note" aria-labelledby="h-rate">
    <div>
      <h2 id="h-rate" style="margin:0 0 4px">Actualiza la tasa del día</h2>
      <p class="small" style="margin:0">{rate.state === 'stale' ? `Lleva ${rate.days} días sin cambiarse.` : 'No sabemos cuándo la cambiaste.'} Los precios en Bs de tu tienda dependen de ella.</p>
    </div>
    <div class="field" style="margin:0">
      <label for="d-rate">Bs por 1 USD</label>
      <input id="d-rate" type="text" inputmode="decimal" bind:value={rateText} onkeydown={(e) => e.key === 'Enter' && updateRate()} />
    </div>
    <button type="button" class="btn" onclick={updateRate} disabled={rateBusy}>{rateBusy ? 'Guardando…' : 'Actualizar'}</button>
  </section>
{/if}

<div class="grid kpis">
  <div class="card kpi"><span class="muted small">Pedidos hoy</span><b>{m.ordersToday}</b></div>
  <div class="card kpi"><span class="muted small">Por atender</span><b>{m.openOrders}</b></div>
  <div class="card kpi"><span class="muted small">Ventas hoy</span><b>{fmt(m.revenueToday)}</b></div>
  <div class="card kpi"><span class="muted small">Ventas 7 días</span><b>{fmt(m.revenue7d)}</b></div>
  <div class="card kpi"><span class="muted small">Ticket promedio</span><b>{fmt(m.averageTicket7d)}</b></div>
</div>

<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-top:12px;align-items:start">
  <section class="card" aria-labelledby="h-chart">
    <h2 id="h-chart">Ventas de los últimos 7 días</h2>
    <p class="muted small">Confirmados y completados <Tip text="Solo cuentan los pedidos confirmados y completados." label="Ayuda: ventas" /></p>
    <div class="bars" role="img" aria-label={'Ventas por día: ' + m.days.map((d) => `${dayName(d.day)} ${fmt(d.revenue)}`).join(', ')}>
      {#each m.days as d}
        <div class="bar">
          <div class="fill" style:height={`${(d.revenue / max) * 100}%`}></div>
          <span class="small muted">{dayName(d.day)}</span>
        </div>
      {/each}
    </div>
  </section>

  <section class="card" aria-labelledby="h-top">
    <h2 id="h-top">Más vendidos</h2>
    {#if m.topProducts.length === 0}
      <p class="muted">Aún no hay ventas esta semana.</p>
    {:else}
      <ol class="list">
        {#each m.topProducts as t}<li><span>{t.name}</span><b>{t.units} u.</b></li>{/each}
      </ol>
    {/if}
  </section>

  <section class="card" aria-labelledby="h-stock">
    <div class="row between"><h2 id="h-stock">Stock que requiere atención</h2><button type="button" class="btn ghost sm" onclick={() => go('inventario')}>Ver inventario</button></div>
    {#if risky.length === 0}
      <p class="muted">Todo en orden: ningún producto está por agotarse.</p>
    {:else}
      <div class="row" style="gap:6px;margin:6px 0 8px" role="status">
        {#if urgentN > 0}<span class="chip bad">{urgentN} en riesgo de quiebre</span>{/if}
        {#if inv.counts.prevent > 0}<span class="chip warn">{inv.counts.prevent} preventivos</span>{/if}
      </div>
      <ul class="list">
        {#each risky.slice(0, SHOW) as r (r.id)}
          <li>
            <span>{r.name}</span>
            <span class={`chip ${r.state === 'prevent' ? 'warn' : 'bad'}`}>{r.state === 'out' ? STATE_LABEL.out : r.coverage !== null ? `Alcanza ${r.coverage < 10 ? r.coverage.toFixed(1) : Math.round(r.coverage)} d` : STATE_LABEL[r.state]}</span>
          </li>
        {/each}
      </ul>
      {#if risky.length > SHOW}<p class="muted small" style="margin:8px 0 0">y {risky.length - SHOW} más en Inventario.</p>{/if}
    {/if}
  </section>
</div>
