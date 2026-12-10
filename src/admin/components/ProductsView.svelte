<script lang="ts">
  import type { AdminProduct } from '../types.ts';
  import {
    adjustStock, bulkPatchFor, formatOfferEndsShort, isLow, isOnOffer, isOut,
    normalizeOfferEndInput, offerPercentOf, parsePrice, parseStock, queryProducts,
    toOfferDateInputValue, type BulkAction, type ProductSort, type StockFilter,
  } from '../../lib/products-admin.ts';
  import { descendantIds } from '../../lib/filters.ts';
  import { formatPrice } from '../../lib/format.ts';
  import { allowed, categories, config, deleteProducts, notify, patchProducts, products } from '../state.ts';
  import Icon from '../../components/Icon.svelte';
  import ProductEditor from './ProductEditor.svelte';
  import ImportSheet from './ImportSheet.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';

  type PanelKind = 'filters' | 'selection' | 'offers' | 'pricing' | 'organize' | null;

  const PAGE = 40;
  let query = $state('');
  let filter = $state<StockFilter>('all');
  let category = $state('');
  let sort = $state<ProductSort>('position');
  let shown = $state(PAGE);
  let selected = $state<string[]>([]);
  let editorOpen = $state(false);
  let importOpen = $state(false);
  let editing = $state<AdminProduct | 'new' | null>(null);
  let bulkPercent = $state('');
  let bulkStock = $state('');
  let bulkCategory = $state('');
  let confirmBulkDelete = $state(false);
  let openPanel = $state<PanelKind>(null);

  // Estado del panel de ofertas (descuento % y/o fecha límite)
  let offerPctInput = $state('20');
  let offerDateInput = $state('');

  const catName = $derived(new Map($categories.map((c) => [c.id, c.name])));
  const canEdit = $derived($allowed('products_edit'));
  const list = $derived(
    queryProducts($products, {
      query, filter, sort,
      categoryIds: category ? descendantIds($categories, category) : null,
    }),
  );
  const visible = $derived(list.slice(0, shown));
  const sel = $derived(new Set(selected));
  const allInListChecked = $derived(list.length > 0 && list.every((p) => sel.has(p.id)));
  const offersInList = $derived(list.filter((p) => isOnOffer(p)));
  const allOffersSelected = $derived(offersInList.length > 0 && offersInList.every((p) => sel.has(p.id)));
  const selectedOffersCount = $derived($products.filter((p) => sel.has(p.id) && isOnOffer(p)).length);
  const selectedSample = $derived(
    $products.find((p) => sel.has(p.id) && p.price > 0) ?? null,
  );
  const counts = $derived({
    all: $products.length,
    offers: $products.filter((p) => isOnOffer(p)).length,
    low: $products.filter(isLow).length,
    out: $products.filter(isOut).length,
    inactive: $products.filter((p) => !p.active).length,
  });
  const activeFilterCount = $derived(
    (filter !== 'all' ? 1 : 0) + (category ? 1 : 0) + (sort !== 'position' ? 1 : 0),
  );
  const todayIso = toOfferDateInputValue(new Date().toISOString());

  // Si el filtro cambia, se vuelve a la primera página.
  $effect(() => { void [query, filter, category, sort]; shown = PAGE; });
  // Si un producto seleccionado desaparece (otro usuario lo borró), se quita de la selección.
  $effect(() => { const ids = new Set($products.map((p) => p.id)); if (selected.some((id) => !ids.has(id))) selected = selected.filter((id) => ids.has(id)); });
  // Si no hay productos seleccionados, cerramos los paneles que requieren selección.
  $effect(() => {
    if (selected.length === 0 && (openPanel === 'offers' || openPanel === 'pricing' || openPanel === 'organize')) {
      openPanel = null;
    }
  });

  const price = (n: number) => ($config ? formatPrice(n, $config.money) : String(n));
  const open = (p: AdminProduct | 'new') => { editing = p; editorOpen = true; };
  const togglePanel = (panel: Exclude<PanelKind, null>) => {
    openPanel = openPanel === panel ? null : panel;
  };
  const toggle = (id: string) => (selected = sel.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleAllList = () => {
    if (allInListChecked) {
      const listIds = new Set(list.map((p) => p.id));
      selected = selected.filter((id) => !listIds.has(id));
    } else {
      selected = [...new Set([...selected, ...list.map((p) => p.id)])];
    }
  };
  const toggleOffersSelection = () => {
    const offerIds = offersInList.map((p) => p.id);
    if (!offerIds.length) return;
    if (allOffersSelected) {
      const drop = new Set(offerIds);
      selected = selected.filter((id) => !drop.has(id));
    } else {
      selected = [...new Set([...selected, ...offerIds])];
    }
  };
  const invertSelection = () => {
    const next = new Set(selected);
    for (const p of list) {
      if (next.has(p.id)) next.delete(p.id);
      else next.add(p.id);
    }
    selected = [...next];
  };
  const resetFilters = () => {
    filter = 'all';
    category = '';
    sort = 'position';
  };

  function commitPrice(p: AdminProduct, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parsePrice(input.value);
    if (v === null) { notify('Escribe un precio válido (ej. 12,50).', 'error'); input.value = String(p.price); return; }
    if (v !== p.price) {
      const invalidatesOffer = p.compareAtPrice !== undefined && p.compareAtPrice <= v;
      void patchProducts([{
        id: p.id,
        patch: { price: v, ...(invalidatesOffer ? { compareAtPrice: undefined, offerEndsAt: undefined } : {}) },
      }]);
    }
  }
  function commitStock(p: AdminProduct, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseStock(input.value);
    if (v === undefined) { notify('El stock es un número entero (0 o más).', 'error'); input.value = String(p.stock ?? ''); return; }
    if (v !== p.stock) void patchProducts([{ id: p.id, patch: { stock: v } }]);
  }
  const step = (p: AdminProduct, d: number) => patchProducts([{ id: p.id, patch: { stock: adjustStock(p.stock, d) } }]);
  const setActive = (p: AdminProduct, active: boolean) => patchProducts([{ id: p.id, patch: { active } }]);

  async function bulk(action: BulkAction) {
    const targets = $products.filter((p) => sel.has(p.id));
    const updates = targets
      .map((p) => ({ id: p.id, patch: bulkPatchFor(p, action) }))
      .filter((u) => Object.keys(u.patch).length > 0);
    if (updates.length === 0) {
      notify('Ningún producto seleccionado requería ese cambio.', 'error');
      return;
    }
    await patchProducts(updates);
    notify(`${updates.length} producto${updates.length === 1 ? '' : 's'} actualizado${updates.length === 1 ? '' : 's'}`);
  }

  function daysPresetIso(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return toOfferDateInputValue(d.toISOString());
  }

  function setOfferDaysPreset(days: number | null) {
    offerDateInput = days === null ? '' : daysPresetIso(days);
  }

  const parsedOfferPct = $derived.by(() => {
    const n = Number(offerPctInput.replace(',', '.'));
    if (!Number.isFinite(n) || n < 1 || n > 90) return null;
    return Math.round(n * 100) / 100;
  });

  const sampleOfferPreview = $derived.by(() => {
    if (!selectedSample || parsedOfferPct === null) return null;
    const regular = selectedSample.compareAtPrice && selectedSample.compareAtPrice > selectedSample.price
      ? selectedSample.compareAtPrice
      : selectedSample.price;
    const nextPrice = Math.max(0.01, Math.round(regular * (1 - parsedOfferPct / 100) * 100) / 100);
    if (!(nextPrice < regular)) return null;
    return { name: selectedSample.name, regular, nextPrice };
  });

  async function applyOfferPanel() {
    if (parsedOfferPct === null) return notify('Indica un descuento entre 1% y 90%.', 'error');
    const offerEndsAt = normalizeOfferEndInput(offerDateInput);
    openPanel = null;
    await bulk({ kind: 'offer-apply', discountPercent: parsedOfferPct, offerEndsAt });
  }

  async function updateOfferDeadlineOnly() {
    const offerEndsAt = normalizeOfferEndInput(offerDateInput);
    openPanel = null;
    await bulk({ kind: 'offer-deadline', offerEndsAt });
  }

  async function applyPercent() {
    const n = Number(bulkPercent.replace(',', '.'));
    if (!Number.isFinite(n) || n === 0 || n < -90 || n > 500) return notify('Escribe un porcentaje, por ejemplo 10 o -15.', 'error');
    await bulk({ kind: 'price-percent', percent: n });
    bulkPercent = '';
  }
  async function applyStockAdd() {
    const n = Number(bulkStock);
    if (!Number.isInteger(n) || n === 0) return notify('Escribe cuántas unidades sumar o restar (ej. 10 o -2).', 'error');
    await bulk({ kind: 'stock-add', amount: n });
    bulkStock = '';
  }
  function askRemoveSelected() {
    if (selected.length > 0) confirmBulkDelete = true;
  }
  async function doRemoveSelected() {
    const ids = [...selected];
    selected = [];
    openPanel = null;
    await deleteProducts(ids);
  }
</script>

<div class="p-toolbar">
  <div class="p-search">
    <label class="sr-only" for="q">Buscar producto</label>
    <input id="q" type="search" placeholder="Buscar por nombre o código…" bind:value={query} />
  </div>
  <div class="p-toolbar-btns">
    <button
      type="button"
      class="btn ghost fn-trigger"
      aria-expanded={openPanel === 'filters'}
      onclick={() => togglePanel('filters')}
    >
      <Icon name="sliders" size={16} />
      <span>Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
    </button>
    {#if list.length > 0}
      <button
        type="button"
        class="btn ghost fn-trigger"
        aria-expanded={openPanel === 'selection'}
        onclick={() => togglePanel('selection')}
      >
        <span>Selección{selected.length > 0 ? ` · ${selected.length}` : ''}</span>
      </button>
    {/if}
    {#if canEdit}
      <button type="button" class="btn ghost" onclick={() => (importOpen = true)}>Importar CSV</button>
    {/if}
    <button type="button" class="btn" onclick={() => open('new')}><Icon name="plus" size={18} />Nuevo producto</button>
  </div>
</div>

{#if selected.length > 0}
  <div class="fnbar" role="region" aria-label="Acciones por grupo para los seleccionados">
    <span class="fnbar-count"><b>{selected.length}</b> seleccionado{selected.length === 1 ? '' : 's'}</span>
    <div class="fnbar-groups">
      {#if canEdit}
        <button
          type="button"
          class="btn ghost sm fn-trigger"
          aria-expanded={openPanel === 'offers'}
          onclick={() => togglePanel('offers')}
        >
          Ofertas
        </button>
      {/if}
      <button
        type="button"
        class="btn ghost sm fn-trigger"
        aria-expanded={openPanel === 'pricing'}
        onclick={() => togglePanel('pricing')}
      >
        Precio y stock
      </button>
      <button
        type="button"
        class="btn ghost sm fn-trigger"
        aria-expanded={openPanel === 'organize'}
        onclick={() => togglePanel('organize')}
      >
        Organizar
      </button>
    </div>
    <button type="button" class="btn ghost sm fnbar-clear" onclick={() => (selected = [])}>Quitar selección</button>
  </div>
{/if}

{#if openPanel === 'filters'}
  <section class="fn-panel" aria-label="Panel de filtros y orden">
    <div class="fn-panel-head">
      <h3>Filtros y orden</h3>
      <div class="row" style="gap:6px">
        {#if activeFilterCount > 0}
          <button type="button" class="btn ghost sm" onclick={resetFilters}>Restablecer</button>
        {/if}
        <button type="button" class="btn ghost sm icon" aria-label="Cerrar panel de filtros" onclick={() => (openPanel = null)}>
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
    <div class="pill-tabs" role="group" aria-label="Filtrar por estado" style="margin-bottom:12px">
      {#each [['all', 'Todos'], ['offers', 'En oferta'], ['low', 'Poco stock'], ['out', 'Agotados'], ['inactive', 'Ocultos']] as [id, label]}
        <button type="button" class="pill" aria-pressed={filter === id} onclick={() => (filter = id as StockFilter)}>{label} · {counts[id as StockFilter]}</button>
      {/each}
    </div>
    <div class="cols2">
      <div class="field" style="margin-bottom:0">
        <label for="cat">Categoría</label>
        <select id="cat" bind:value={category}>
          <option value="">Todas las categorías</option>
          {#each $categories as c}<option value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>{/each}
        </select>
      </div>
      <div class="field" style="margin-bottom:0">
        <label for="sort">Ordenar por</label>
        <select id="sort" bind:value={sort}>
          <option value="position">Orden de la tienda</option>
          <option value="updated">Recién editados</option>
          <option value="name">Nombre</option>
          <option value="price-asc">Precio: menor a mayor</option>
          <option value="price-desc">Precio: mayor a menor</option>
          <option value="stock-asc">Menos stock primero</option>
        </select>
      </div>
    </div>
  </section>
{:else if openPanel === 'selection' && list.length > 0}
  <section class="fn-panel" aria-label="Panel de selección rápida">
    <div class="fn-panel-head">
      <h3>Selección rápida</h3>
      <button type="button" class="btn ghost sm icon" aria-label="Cerrar panel de selección" onclick={() => (openPanel = null)}>
        <Icon name="close" size={16} />
      </button>
    </div>
    <div class="row" style="gap:8px">
      <button type="button" class="btn ghost sm" aria-pressed={allInListChecked} onclick={toggleAllList}>
        {allInListChecked ? `Deseleccionar todos (${list.length})` : `Seleccionar todos (${list.length})`}
      </button>
      {#if offersInList.length > 0}
        <button type="button" class="btn ghost sm" aria-pressed={allOffersSelected} onclick={toggleOffersSelection}>
          {allOffersSelected ? `Quitar en oferta (${offersInList.length})` : `En oferta (${offersInList.length})`}
        </button>
      {/if}
      {#if selected.length > 0}
        <button type="button" class="btn ghost sm" onclick={invertSelection}>Invertir selección</button>
        <button type="button" class="btn ghost sm" onclick={() => (selected = [])}>Limpiar selección</button>
      {/if}
      <span class="small muted" style="margin-left:auto">{selected.length} de {list.length} elegido{selected.length === 1 ? '' : 's'}</span>
    </div>
  </section>
{:else if openPanel === 'offers' && selected.length > 0 && canEdit}
  <section class="fn-panel" aria-label="Panel de ofertas">
    <div class="fn-panel-head">
      <h3>Ofertas para {selected.length} seleccionado{selected.length === 1 ? '' : 's'}</h3>
      <button type="button" class="btn ghost sm icon" aria-label="Cerrar panel de ofertas" onclick={() => (openPanel = null)}>
        <Icon name="close" size={16} />
      </button>
    </div>
    <form onsubmit={(e) => { e.preventDefault(); void applyOfferPanel(); }}>
      <div class="cols2">
        <div class="field" style="margin-bottom:0">
          <label for="bulk-offer-pct">Descuento (%)</label>
          <div class="offer-presets" style="margin-bottom:4px">
            {#each ['10', '15', '20', '30', '50'] as pct}
              <button type="button" class="btn ghost sm" aria-pressed={offerPctInput === pct} onclick={() => (offerPctInput = pct)}>-{pct}%</button>
            {/each}
          </div>
          <input id="bulk-offer-pct" type="text" inputmode="decimal" bind:value={offerPctInput} placeholder="20" />
          {#if sampleOfferPreview}
            <span class="hint">
              Ejemplo ({sampleOfferPreview.name}): <s>{price(sampleOfferPreview.regular)}</s> → <b>{price(sampleOfferPreview.nextPrice)}</b>
            </span>
          {/if}
        </div>
        <div class="field" style="margin-bottom:0">
          <label for="bulk-offer-end">Fecha límite <span class="muted">(opcional)</span></label>
          <div class="offer-presets" style="margin-bottom:4px">
            <button type="button" class="btn ghost sm" aria-pressed={!offerDateInput} onclick={() => setOfferDaysPreset(null)}>Sin límite</button>
            {#each [3, 7, 15] as d}
              <button type="button" class="btn ghost sm" aria-pressed={offerDateInput === daysPresetIso(d)} onclick={() => setOfferDaysPreset(d)}>{d} días</button>
            {/each}
          </div>
          <input id="bulk-offer-end" type="date" min={todayIso} bind:value={offerDateInput} />
          <span class="hint">
            {offerDateInput
              ? 'Al vencer la fecha vuelve automáticamente al precio regular.'
              : 'Sin fecha límite: la oferta sigue activa hasta que la quites.'}
          </span>
        </div>
      </div>
      <div class="fn-panel-foot">
        <button type="submit" class="btn sm">Aplicar{parsedOfferPct ? ` -${parsedOfferPct}%` : ' oferta'}</button>
        {#if selectedOffersCount > 0}
          <button type="button" class="btn ghost sm" onclick={updateOfferDeadlineOnly}>
            {offerDateInput ? 'Solo actualizar fecha límite' : 'Quitar fecha límite'}
          </button>
          <button type="button" class="btn ghost sm" onclick={() => { openPanel = null; void bulk({ kind: 'offer-clear' }); }}>
            Quitar oferta ({selectedOffersCount})
          </button>
        {/if}
      </div>
    </form>
  </section>
{:else if openPanel === 'pricing' && selected.length > 0}
  <section class="fn-panel" aria-label="Panel de precio y stock">
    <div class="fn-panel-head">
      <h3>Precio y stock ({selected.length} seleccionado{selected.length === 1 ? '' : 's'})</h3>
      <button type="button" class="btn ghost sm icon" aria-label="Cerrar panel de precio y stock" onclick={() => (openPanel = null)}>
        <Icon name="close" size={16} />
      </button>
    </div>
    <div class="cols2">
      <div class="field" style="margin-bottom:0">
        <label for="bs">Sumar o restar stock</label>
        <div class="row" style="gap:6px;flex-wrap:nowrap">
          <input id="bs" type="text" inputmode="numeric" placeholder="Ej. 10 o -2" bind:value={bulkStock} />
          <button type="button" class="btn sm" onclick={applyStockAdd}>Aplicar</button>
        </div>
      </div>
      {#if canEdit}
        <div class="field" style="margin-bottom:0">
          <label for="bp">Ajustar precio en porcentaje</label>
          <div class="row" style="gap:6px;flex-wrap:nowrap">
            <input id="bp" type="text" inputmode="decimal" placeholder="Ej. 10 o -15" bind:value={bulkPercent} />
            <button type="button" class="btn sm" onclick={applyPercent}>Aplicar</button>
          </div>
        </div>
      {/if}
    </div>
  </section>
{:else if openPanel === 'organize' && selected.length > 0}
  <section class="fn-panel" aria-label="Panel para organizar catálogo">
    <div class="fn-panel-head">
      <h3>Organizar ({selected.length} seleccionado{selected.length === 1 ? '' : 's'})</h3>
      <button type="button" class="btn ghost sm icon" aria-label="Cerrar panel de organización" onclick={() => (openPanel = null)}>
        <Icon name="close" size={16} />
      </button>
    </div>
    <div class="cols2">
      <div class="field" style="margin-bottom:0">
        <span class="label">Visibilidad en la tienda</span>
        <div class="row" style="gap:8px">
          <button type="button" class="btn ghost sm" onclick={() => bulk({ kind: 'activate', value: true })}>Mostrar</button>
          <button type="button" class="btn ghost sm" onclick={() => bulk({ kind: 'activate', value: false })}>Ocultar</button>
        </div>
      </div>
      {#if canEdit}
        <div class="field" style="margin-bottom:0">
          <label for="bc">Mover a categoría</label>
          <div class="row" style="gap:6px;flex-wrap:nowrap">
            <select id="bc" bind:value={bulkCategory}><option value="">Elegir categoría…</option>{#each $categories as c}<option value={c.id}>{c.name}</option>{/each}</select>
            <button type="button" class="btn sm" disabled={!bulkCategory} onclick={() => bulk({ kind: 'category', categoryId: bulkCategory })}>Mover</button>
          </div>
        </div>
      {/if}
    </div>
    {#if canEdit}
      <div class="fn-panel-foot">
        <button type="button" class="btn danger sm" onclick={askRemoveSelected}>Eliminar seleccionados ({selected.length})</button>
      </div>
    {/if}
  </section>
{/if}

{#if list.length === 0}
  <div class="card empty">
    {#if $products.length === 0}
      <p><b>Aún no tienes productos.</b></p>
      <div class="row" style="justify-content:center"><button type="button" class="btn" onclick={() => open('new')}>Crear el primero</button>{#if canEdit}<button type="button" class="btn ghost" onclick={() => (importOpen = true)}>Importar desde CSV</button>{/if}</div>
    {:else if filter === 'offers'}
      <p><b>No hay productos en oferta ahora mismo.</b></p>
      <p class="small">Puedes elegir productos en «Todos» y abrir «Ofertas».</p>
    {:else}<p>Ningún producto coincide con la búsqueda.</p>{/if}
  </div>
{:else}
  <div class="tablewrap has-cards">
    <table class="t">
      <caption class="sr-only">Productos. Puedes cambiar precio, stock y visibilidad directamente en la tabla.</caption>
      <thead><tr>
        <th style="width:44px"><input type="checkbox" checked={allInListChecked} onchange={toggleAllList} aria-label="Seleccionar todos los filtrados" /></th>
        <th>Producto</th><th>Categoría</th><th class="right">Precio</th><th>Stock</th><th>Visible</th>
      </tr></thead>
      <tbody>
        {#each visible as p (p.id)}
          {@const offerPct = offerPercentOf(p)}
          <tr class:off={!p.active} data-selected={sel.has(p.id)}>
            <td><input type="checkbox" checked={sel.has(p.id)} onchange={() => toggle(p.id)} aria-label={`Seleccionar ${p.name}`} /></td>
            <td>
              <div class="row" style="flex-wrap:nowrap">
                <img class="thumb" src={p.images[0]?.src ?? ''} alt="" loading="lazy" width="44" height="44" />
                <div>
                  <button type="button" class="btn ghost sm" style="border:0;padding:0;min-height:44px;text-align:left;font-weight:600" onclick={() => open(p)}>{p.name}</button>
                  {#if p.sku}<div class="small muted" style="margin-top:-8px">{p.sku}</div>{/if}
                </div>
              </div>
            </td>
            <td class="muted">{catName.get(p.categoryId) ?? '—'}</td>
            <td class="right">
              <div class="price-cell">
                <label class="sr-only" for={`pr-${p.id}`}>Precio de {p.name}</label>
                <input id={`pr-${p.id}`} class="cell-input" type="text" inputmode="decimal" value={p.price} onchange={(e) => commitPrice(p, e)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                {#if p.compareAtPrice && p.compareAtPrice > p.price}
                  <div class="offer-cell-meta">
                    <s class="small muted">{price(p.compareAtPrice)}</s>
                    {#if offerPct !== null}<span class="chip offer-pct">-{offerPct}%</span>{/if}
                  </div>
                  {#if p.offerEndsAt}<div class="small muted">{formatOfferEndsShort(p.offerEndsAt)}</div>{/if}
                {/if}
              </div>
            </td>
            <td>
              {#if p.stock === null}
                <button type="button" class="btn ghost sm" onclick={() => patchProducts([{ id: p.id, patch: { stock: 0 } }])} title="Empezar a controlar el stock">Sin control</button>
              {:else}
                <div class="stepper">
                  <button type="button" class="btn ghost sm icon" aria-label={`Restar 1 al stock de ${p.name}`} onclick={() => step(p, -1)} disabled={p.stock <= 0}><Icon name="minus" size={16} /></button>
                  <label class="sr-only" for={`st-${p.id}`}>Stock de {p.name}</label>
                  <input id={`st-${p.id}`} type="text" inputmode="numeric" value={p.stock} onchange={(e) => commitStock(p, e)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                  <button type="button" class="btn ghost sm icon" aria-label={`Sumar 1 al stock de ${p.name}`} onclick={() => step(p, 1)}><Icon name="plus" size={16} /></button>
                </div>
                {#if isOut(p)}<span class="chip bad">Agotado</span>{:else if isLow(p)}<span class="chip warn">Poco</span>{/if}
              {/if}
            </td>
            <td><label class="switch"><input type="checkbox" checked={p.active} onchange={(e) => setActive(p, e.currentTarget.checked)} /><span class="sr-only">{p.name} visible en la tienda</span></label></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <!-- Móvil: tarjetas con selección y oferta claras -->
  <div class="cards-m">
    {#each visible as p (p.id)}
      {@const offerPct = offerPercentOf(p)}
      <article class="pcard" class:off={!p.active} class:is-sel={sel.has(p.id)}>
        <img class="thumb" src={p.images[0]?.src ?? ''} alt="" loading="lazy" width="56" height="56" />
        <div style="min-width:0">
          <div class="row between" style="gap:6px;flex-wrap:nowrap;align-items:flex-start">
            <button type="button" class="btn ghost sm" style="border:0;padding:0;font-weight:600;text-align:left;min-height:32px" onclick={() => open(p)}>{p.name}</button>
            <input type="checkbox" checked={sel.has(p.id)} onchange={() => toggle(p.id)} aria-label={`Elegir ${p.name}`} />
          </div>
          <div class="small muted">
            {catName.get(p.categoryId) ?? '—'} · <b>{price(p.price)}</b>
            {#if p.compareAtPrice && p.compareAtPrice > p.price}
              <s>{price(p.compareAtPrice)}</s>
              {#if offerPct !== null}<span class="chip offer-pct">-{offerPct}%</span>{/if}
            {/if}
          </div>
          {#if p.compareAtPrice && p.compareAtPrice > p.price && p.offerEndsAt}
            <div class="small muted">{formatOfferEndsShort(p.offerEndsAt)}</div>
          {/if}
        </div>
        <div class="acts">
          {#if p.stock === null}
            <button type="button" class="btn ghost sm" onclick={() => patchProducts([{ id: p.id, patch: { stock: 0 } }])}>Controlar stock</button>
          {:else}
            <div class="stepper">
              <button type="button" class="btn ghost icon" aria-label={`Restar 1 al stock de ${p.name}`} onclick={() => step(p, -1)} disabled={p.stock <= 0}><Icon name="minus" size={16} /></button>
              <b style="min-width:2ch;text-align:center" aria-label={`Stock: ${p.stock}`}>{p.stock}</b>
              <button type="button" class="btn ghost icon" aria-label={`Sumar 1 al stock de ${p.name}`} onclick={() => step(p, 1)}><Icon name="plus" size={16} /></button>
            </div>
          {/if}
          <label class="switch" style="margin-left:auto"><input type="checkbox" checked={p.active} onchange={(e) => setActive(p, e.currentTarget.checked)} />Visible</label>
        </div>
      </article>
    {/each}
  </div>

  {#if list.length > shown}
    <div class="row" style="justify-content:center;margin-top:14px"><button type="button" class="btn ghost" onclick={() => (shown += PAGE)}>Mostrar más ({list.length - shown} restantes)</button></div>
  {/if}
{/if}

<ProductEditor product={editing} bind:open={editorOpen} />

<ImportSheet bind:open={importOpen} />

<ConfirmDialog
  bind:open={confirmBulkDelete}
  title="Eliminar productos"
  message={`¿Eliminar ${selected.length} producto(s)? No se puede deshacer.`}
  confirmLabel="Eliminar"
  onconfirm={doRemoveSelected}
/>

