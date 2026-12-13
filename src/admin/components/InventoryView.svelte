<script lang="ts">
  import Tip from './Tip.svelte';
  /**
   * Inventario preventivo: qué se va a acabar antes de que el cliente lo note.
   * Los cálculos están en lib/inventory.ts (con tests); aquí solo se dibuja.
   *  - Semáforo por producto con cobertura en días, clase ABC, punto de reorden y compra sugerida.
   *  - Conteo cíclico (ciego) de los productos clase A de hoy.
   */
  import {
    CYCLE_COUNT_SIZE, REVIEW_EVERY, STATE_HELP, STATE_LABEL, buildInventory, cycleCountList, purchaseCsv,
    type InvRow, type StockState,
  } from '../../lib/inventory.ts';
  import { parseStock } from '../../lib/products-admin.ts';
  import { matchesWords, queryWords } from '../../lib/filters.ts';
  import { allowed, config, notify, orders, patchProducts, products } from '../state.ts';

  const PAGE = 50;
  type View = 'tabla' | 'conteo';
  let view = $state<View>('tabla');
  let filter = $state<StockState | 'all' | 'urgent'>('urgent');
  let abc = $state<'' | 'A' | 'B' | 'C'>('');
  let query = $state('');
  let shown = $state(PAGE);
  let counted = $state<Record<string, string>>({});
  const today = new Date();

  const report = $derived(
    buildInventory(
      $products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, stock: p.stock, active: p.active, price: p.price, leadTime: p.leadTime, createdAt: p.createdAt })),
      $orders.map((o) => ({ status: o.status, createdAt: o.createdAt, items: o.items.map((i) => ({ productId: i.productId, quantity: i.quantity, price: i.price })) })),
      $config?.inventory,
      new Date(),
    ),
  );
  const canEdit = $derived($allowed('products_edit'));
  const canStock = $derived($allowed('products'));
  const urgent = $derived(report.counts.out + report.counts.critical);

  const list = $derived.by(() => {
    const words = queryWords(query);
    return report.rows.filter((r) => {
      if (abc && r.abc !== abc) return false;
      if (filter === 'urgent' && r.state !== 'out' && r.state !== 'critical') return false;
      if (filter !== 'all' && filter !== 'urgent' && r.state !== filter) return false;
      return matchesWords(words, [r.name, r.sku]);
    });
  });
  const visible = $derived(list.slice(0, shown));
  const toBuy = $derived(report.rows.filter((r) => r.suggested > 0).length);
  const todays = $derived(cycleCountList(report.rows, today, CYCLE_COUNT_SIZE));

  $effect(() => { void filter; void abc; void query; shown = PAGE; });

  const days = (c: number | null) => (c === null ? '—' : c >= 999 ? '999+' : c < 10 ? c.toFixed(1) : String(Math.round(c)));
  const rate = (v: number) => (v === 0 ? '0' : v < 1 ? v.toFixed(2) : v.toFixed(1));
  const TONE: Record<StockState, string> = { out: 'bad', critical: 'bad', prevent: 'warn', ok: 'ok', idle: '', untracked: '' };
  const DOT: Record<StockState, string> = { out: '🔴', critical: '🔴', prevent: '🟡', ok: '🟢', idle: '⚪', untracked: '⚪' };

  function commitLead(r: InvRow, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const n = Number(input.value.trim());
    if (!Number.isInteger(n) || n < 0 || n > 120) { notify('El lead time son días enteros (0 a 120).', 'error'); input.value = String(r.leadTime); return; }
    if (n !== r.leadTime) void patchProducts([{ id: r.id, patch: { leadTime: n } }]);
  }
  const setActive = (r: InvRow, active: boolean) => patchProducts([{ id: r.id, patch: { active } }]);

  function downloadPurchase() {
    const url = URL.createObjectURL(new Blob([purchaseCsv(report.rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `compra-sugerida-${today.toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Conteo ciego: el sistema no muestra su cantidad hasta que se escribe lo contado.
  const countOf = (id: string) => parseStock(counted[id] ?? '');
  function adjustTo(r: InvRow) {
    const n = countOf(r.id);
    if (n === undefined) return;
    void patchProducts([{ id: r.id, patch: { stock: n } }]);
    notify(`Stock de «${r.name}» ajustado a ${n}.`);
    counted = { ...counted, [r.id]: '' };
  }

  const FILTERS: [StockState | 'all' | 'urgent', string, number][] = $derived([
    ['urgent', 'Urgente', urgent],
    ['prevent', 'Preventivo', report.counts.prevent],
    ['ok', 'Óptimo', report.counts.ok],
    ['idle', 'Sin ventas', report.counts.idle],
    ['all', 'Todos', report.rows.length],
  ]);
</script>

<div class="row" style="justify-content:space-between;align-items:flex-end;margin-bottom:12px">
  <div>
    <p class="muted small" style="margin:0">Ventas de los últimos {report.windowDays} días <Tip text="Disponible = stock − pedidos abiertos por entregar." label="Ayuda: disponible" /></p>
  </div>
  <div class="pill-tabs" role="group" aria-label="Vista">
    <button type="button" class="pill" aria-pressed={view === 'tabla'} onclick={() => (view = 'tabla')}>Semáforo</button>
    <button type="button" class="pill" aria-pressed={view === 'conteo'} onclick={() => (view = 'conteo')}>Conteo de hoy</button>
  </div>
</div>

{#if report.partial}
  <p class="card small" role="note">Hay muchos pedidos: el panel solo carga los últimos 500, así que la venta diaria puede estar subestimada.</p>
{/if}

{#if view === 'tabla'}
  <div class="row" role="status" aria-live="polite" style="gap:8px;margin-bottom:10px">
    {#if urgent > 0}
      <span class="chip bad">{urgent} en riesgo de quiebre</span>
    {:else}
      <span class="chip ok">Sin riesgo de quiebre ahora</span>
    {/if}
    {#if report.counts.prevent > 0}<span class="chip warn">{report.counts.prevent} para preparar compra</span>{/if}
    <span class="chip">A {report.counts.A} · B {report.counts.B} · C {report.counts.C}</span>
  </div>

  <div class="pill-tabs" role="group" aria-label="Filtrar por estado" style="margin-bottom:10px">
    {#each FILTERS as [id, label, n]}
      <button type="button" class="pill" aria-pressed={filter === id} onclick={() => (filter = id)}>{label} · {n}</button>
    {/each}
  </div>

  <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <div style="flex:1;min-width:180px">
      <label class="sr-only" for="inv-q">Buscar</label>
      <input id="inv-q" type="search" placeholder="Buscar por nombre o código…" bind:value={query} />
    </div>
    <label class="sr-only" for="inv-abc">Clase</label>
    <select id="inv-abc" bind:value={abc} style="width:auto">
      <option value="">Todas las clases</option>
      <option value="A">Clase A · revisar {REVIEW_EVERY.A}</option>
      <option value="B">Clase B · revisar {REVIEW_EVERY.B}</option>
      <option value="C">Clase C · revisar {REVIEW_EVERY.C}</option>
    </select>
    <button type="button" class="btn ghost" onclick={downloadPurchase} disabled={toBuy === 0}>Compra sugerida (CSV){toBuy ? ` · ${toBuy}` : ''}</button>
  </div>

  {#if list.length === 0}
    <div class="card" style="text-align:center">
      <p style="margin:0">{report.rows.length === 0 ? 'Aún no hay productos.' : filter === 'urgent' ? 'Nada en riesgo por ahora.' : 'No hay productos con ese filtro.'}</p>
    </div>
  {:else}
    <div class="tablewrap has-cards">
      <table class="t">
        <caption class="sr-only">Inventario por producto, ordenado de lo más urgente a lo menos urgente.</caption>
        <thead><tr>
          <th>Producto</th><th>Clase</th><th>Estado</th><th class="right">Stock</th><th class="right">Comprometido</th>
          <th class="right">Disponible</th><th class="right">Venta/día</th><th class="right">Cobertura (días)</th>
          <th class="right">Lead time</th><th class="right">Reorden</th><th class="right">Comprar</th><th>Tienda</th>
        </tr></thead>
        <tbody>
          {#each visible as r (r.id)}
            <tr class:off={!r.active}>
              <td><b>{r.name}</b>{#if r.sku}<div class="small muted">{r.sku}</div>{/if}</td>
              <td><span class="chip" title={`Revisar ${REVIEW_EVERY[r.abc]}`}>{r.abc}</span></td>
              <td><span class={`chip ${TONE[r.state]}`} title={STATE_HELP[r.state]}><span aria-hidden="true">{DOT[r.state]}</span> {STATE_LABEL[r.state]}</span></td>
              <td class="right">{r.stock ?? '∞'}</td>
              <td class="right">{r.committed}</td>
              <td class="right"><b>{r.available ?? '∞'}</b></td>
              <td class="right">{rate(r.vdp)}</td>
              <td class="right">{days(r.coverage)}</td>
              <td class="right">
                {#if canEdit}
                  <label class="sr-only" for={`lt-${r.id}`}>Lead time en días de {r.name}</label>
                  <input id={`lt-${r.id}`} class="cell-input" type="text" inputmode="numeric" value={r.leadTime} onchange={(e) => commitLead(r, e)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                {:else}{r.leadTime}{/if}
              </td>
              <td class="right">{r.rop}</td>
              <td class="right">{r.suggested > 0 ? r.suggested : '—'}</td>
              <td>
                {#if canEdit && r.active && (r.state === 'out' || r.state === 'critical')}
                  <button type="button" class="btn ghost sm" onclick={() => setActive(r, false)}>Ocultar</button>
                {:else if canEdit && !r.active}
                  <button type="button" class="btn ghost sm" onclick={() => setActive(r, true)}>Mostrar</button>
                {:else}<span class="muted small">{r.active ? 'Visible' : 'Oculto'}</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="cards-m">
      {#each visible as r (r.id)}
        <article class="card" class:off={!r.active} style="margin-bottom:8px">
          <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px">
            <div><b>{r.name}</b>{#if r.sku}<div class="small muted">{r.sku}</div>{/if}</div>
            <span class={`chip ${TONE[r.state]}`}><span aria-hidden="true">{DOT[r.state]}</span> {STATE_LABEL[r.state]}</span>
          </div>
          <dl class="small" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px 10px;margin:10px 0">
            <div><dt class="muted">Disponible</dt><dd style="margin:0"><b>{r.available ?? '∞'}</b></dd></div>
            <div><dt class="muted">Cobertura</dt><dd style="margin:0">{days(r.coverage)} días</dd></div>
            <div><dt class="muted">Comprar</dt><dd style="margin:0">{r.suggested > 0 ? r.suggested : '—'}</dd></div>
            <div><dt class="muted">Clase</dt><dd style="margin:0">{r.abc}</dd></div>
            <div><dt class="muted">Venta/día</dt><dd style="margin:0">{rate(r.vdp)}</dd></div>
            <div><dt class="muted">Reorden</dt><dd style="margin:0">{r.rop}</dd></div>
          </dl>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            {#if canEdit}
              <label class="small" for={`ltm-${r.id}`}>Lead time (días)</label>
              <input id={`ltm-${r.id}`} class="cell-input" type="text" inputmode="numeric" value={r.leadTime} onchange={(e) => commitLead(r, e)} />
              {#if r.active && (r.state === 'out' || r.state === 'critical')}
                <button type="button" class="btn ghost sm" onclick={() => setActive(r, false)}>Ocultar en la tienda</button>
              {:else if !r.active}
                <button type="button" class="btn ghost sm" onclick={() => setActive(r, true)}>Mostrar en la tienda</button>
              {/if}
            {/if}
          </div>
        </article>
      {/each}
    </div>

    {#if list.length > shown}
      <p style="text-align:center"><button type="button" class="btn ghost" onclick={() => (shown += PAGE)}>Ver más ({list.length - shown})</button></p>
    {/if}
  {/if}

  <details class="card" style="margin-top:14px">
    <summary><b>¿Cómo se lee esto?</b></summary>
    <ul class="small" style="margin:8px 0 0;padding-left:18px">
      <li><b>Clase A</b>: los productos que hacen el 80 % de tus ventas (revisar {REVIEW_EVERY.A}). <b>B</b>: hasta el 95 % ({REVIEW_EVERY.B}). <b>C</b>: el resto ({REVIEW_EVERY.C}).</li>
      <li><b>Cobertura</b> = disponible ÷ venta diaria. <b>Reorden</b> = venta diaria × lead time + colchón de seguridad.</li>
      <li>🔴 <b>Crítico</b>: alcanza menos días que el lead time. 🟡 <b>Preventivo</b>: cerca del punto de reorden. 🟢 <b>Óptimo</b>: cobertura de sobra.</li>
      <li>Un pedido descuenta del stock cuando pasa a <b>completado</b>; mientras esté abierto cuenta como comprometido.</li>
      <li>Si un producto crítico no tiene reposición a la vista, ocúltalo en la tienda para evitar ventas sin respaldo.</li>
    </ul>
  </details>
{:else}
  <section class="card" aria-labelledby="h-count">
    <h2 id="h-count" style="margin-top:0">Conteo de hoy</h2>
    {#if todays.length === 0}
      <p class="muted">No hay productos con control de stock para contar.</p>
    {:else}
      <p class="muted small">Cuenta estos {todays.length} productos y escribe lo que hay. <Tip text="No mostramos la cantidad del sistema hasta que la escribes, para que el conteo sea honesto. Mañana tocan otros." label="Ayuda: conteo" /></p>
      <ul style="list-style:none;margin:0;padding:0">
        {#each todays as r (r.id)}
          {@const n = countOf(r.id)}
          <li class="row" style="justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--a-line, #e5e5e5);flex-wrap:wrap">
            <div style="min-width:160px"><b>{r.name}</b>{#if r.sku}<div class="small muted">{r.sku}</div>{/if}</div>
            <div class="row" style="gap:8px">
              <label class="sr-only" for={`cnt-${r.id}`}>Cantidad contada de {r.name}</label>
              <input id={`cnt-${r.id}`} class="cell-input" type="text" inputmode="numeric" placeholder="Contado" value={counted[r.id] ?? ''} oninput={(e) => (counted = { ...counted, [r.id]: e.currentTarget.value })} />
              {#if n !== undefined}
                {#if n === r.stock}
                  <span class="chip ok">Coincide</span>
                {:else}
                  <span class="chip warn" role="status">Sistema: {r.stock} · diferencia {n - (r.stock ?? 0) > 0 ? '+' : ''}{n - (r.stock ?? 0)}</span>
                  {#if canStock}<button type="button" class="btn sm" onclick={() => adjustTo(r)}>Ajustar a {n}</button>{/if}
                {/if}
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
