<script lang="ts">
  import type { AdminProduct } from '../types.ts';
  import { adjustStock, bulkPatchFor, isLow, isOut, parsePrice, parseStock, queryProducts, type BulkAction, type ProductSort, type StockFilter } from '../../lib/products-admin.ts';
  import { descendantIds } from '../../lib/filters.ts';
  import { formatPrice } from '../../lib/format.ts';
  import { allowed, categories, config, deleteProducts, notify, patchProducts, products } from '../state.ts';
  import Icon from '../../components/Icon.svelte';
  import ProductEditor from './ProductEditor.svelte';
  import ImportSheet from './ImportSheet.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';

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
  const allChecked = $derived(visible.length > 0 && visible.every((p) => sel.has(p.id)));
  const counts = $derived({
    all: $products.length,
    low: $products.filter(isLow).length,
    out: $products.filter(isOut).length,
    inactive: $products.filter((p) => !p.active).length,
  });
  // Si el filtro cambia, se vuelve a la primera página.
  $effect(() => { void [query, filter, category, sort]; shown = PAGE; });
  // Si un producto seleccionado desaparece (otro usuario lo borró), se quita de la selección.
  $effect(() => { const ids = new Set($products.map((p) => p.id)); if (selected.some((id) => !ids.has(id))) selected = selected.filter((id) => ids.has(id)); });

  const price = (n: number) => ($config ? formatPrice(n, $config.money) : String(n));
  const open = (p: AdminProduct | 'new') => { editing = p; editorOpen = true; };
  const toggle = (id: string) => (selected = sel.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleAll = () => (selected = allChecked ? [] : visible.map((p) => p.id));

  function commitPrice(p: AdminProduct, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parsePrice(input.value);
    if (v === null) { notify('Escribe un precio válido (ej. 12,50).', 'error'); input.value = String(p.price); return; }
    if (v !== p.price) void patchProducts([{ id: p.id, patch: { price: v, ...(p.compareAtPrice !== undefined && p.compareAtPrice <= v ? { compareAtPrice: undefined } : {}) } }]);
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
    await patchProducts(targets.map((p) => ({ id: p.id, patch: bulkPatchFor(p, action) })));
    notify(`${targets.length} producto${targets.length === 1 ? '' : 's'} actualizado${targets.length === 1 ? '' : 's'}`);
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
    await deleteProducts(ids);
  }
</script>

<div class="row between" style="margin-bottom:12px">
  <div class="row" style="flex:1;min-width:220px">
    <div style="position:relative;flex:1;min-width:180px">
      <label class="sr-only" for="q">Buscar producto</label>
      <input id="q" type="search" placeholder="Buscar por nombre o código…" bind:value={query} />
    </div>
    <label class="sr-only" for="cat">Categoría</label>
    <select id="cat" bind:value={category} style="width:auto;max-width:180px">
      <option value="">Todas las categorías</option>
      {#each $categories as c}<option value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>{/each}
    </select>
    <label class="sr-only" for="sort">Ordenar</label>
    <select id="sort" bind:value={sort} style="width:auto">
      <option value="position">Orden de la tienda</option>
      <option value="updated">Recién editados</option>
      <option value="name">Nombre</option>
      <option value="price-asc">Precio: menor a mayor</option>
      <option value="price-desc">Precio: mayor a menor</option>
      <option value="stock-asc">Menos stock primero</option>
    </select>
  </div>
  <div class="row" style="gap:8px">
    {#if canEdit}<button type="button" class="btn ghost" onclick={() => (importOpen = true)}>Importar CSV</button>{/if}
    <button type="button" class="btn" onclick={() => open('new')}><Icon name="plus" size={18} />Nuevo producto</button>
  </div>
</div>

<div class="pill-tabs" role="group" aria-label="Filtrar por estado" style="margin-bottom:12px">
  {#each [['all', 'Todos'], ['low', 'Poco stock'], ['out', 'Agotados'], ['inactive', 'Ocultos']] as [id, label]}
    <button type="button" class="pill" aria-pressed={filter === id} onclick={() => (filter = id as StockFilter)}>{label} · {counts[id as StockFilter]}</button>
  {/each}
</div>

{#if selected.length > 0}
  <div class="bulkbar" role="region" aria-label="Acciones para los seleccionados">
    <b>{selected.length} seleccionado{selected.length === 1 ? '' : 's'}</b>
    <button type="button" class="btn sm" onclick={() => bulk({ kind: 'activate', value: true })}>Mostrar</button>
    <button type="button" class="btn sm" onclick={() => bulk({ kind: 'activate', value: false })}>Ocultar</button>
    <span class="row" style="gap:4px"><label class="sr-only" for="bs">Sumar stock</label><input id="bs" type="text" inputmode="numeric" placeholder="+ stock" bind:value={bulkStock} style="width:84px" /><button type="button" class="btn sm" onclick={applyStockAdd}>Aplicar</button></span>
    {#if canEdit}
      <span class="row" style="gap:4px"><label class="sr-only" for="bp">Cambiar precios en porcentaje</label><input id="bp" type="text" inputmode="decimal" placeholder="% precio" bind:value={bulkPercent} style="width:92px" /><button type="button" class="btn sm" onclick={applyPercent}>Aplicar</button></span>
      <span class="row" style="gap:4px"><label class="sr-only" for="bc">Mover a categoría</label>
        <select id="bc" bind:value={bulkCategory}><option value="">Mover a…</option>{#each $categories as c}<option value={c.id}>{c.name}</option>{/each}</select>
        <button type="button" class="btn sm" disabled={!bulkCategory} onclick={() => bulk({ kind: 'category', categoryId: bulkCategory })}>Mover</button></span>
      <button type="button" class="btn sm" onclick={askRemoveSelected}>Eliminar</button>
    {/if}
    <button type="button" class="btn sm" style="margin-left:auto" onclick={() => (selected = [])}>Quitar selección</button>
  </div>
{/if}

{#if list.length === 0}
  <div class="card empty">
    {#if $products.length === 0}
      <p><b>Aún no tienes productos.</b></p>
      <div class="row" style="justify-content:center"><button type="button" class="btn" onclick={() => open('new')}>Crear el primero</button>{#if canEdit}<button type="button" class="btn ghost" onclick={() => (importOpen = true)}>Importar desde CSV</button>{/if}</div>
    {:else}<p>Ningún producto coincide con la búsqueda.</p>{/if}
  </div>
{:else}
  <div class="tablewrap has-cards">
    <table class="t">
      <caption class="sr-only">Productos. Puedes cambiar precio, stock y visibilidad directamente en la tabla.</caption>
      <thead><tr>
        <th style="width:44px"><input type="checkbox" checked={allChecked} onchange={toggleAll} aria-label="Seleccionar todos los visibles" /></th>
        <th>Producto</th><th>Categoría</th><th class="right">Precio</th><th>Stock</th><th>Visible</th>
      </tr></thead>
      <tbody>
        {#each visible as p (p.id)}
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
              <label class="sr-only" for={`pr-${p.id}`}>Precio de {p.name}</label>
              <input id={`pr-${p.id}`} class="cell-input" type="text" inputmode="decimal" value={p.price} onchange={(e) => commitPrice(p, e)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              {#if p.compareAtPrice}<div class="small muted"><s>{price(p.compareAtPrice)}</s></div>{/if}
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

  <!-- Móvil: tarjetas con lo esencial (stock en pocos toques) -->
  <div class="cards-m">
    {#each visible as p (p.id)}
      <article class="pcard" class:off={!p.active}>
        <img class="thumb" src={p.images[0]?.src ?? ''} alt="" loading="lazy" width="56" height="56" />
        <div>
          <button type="button" class="btn ghost sm" style="border:0;padding:0;font-weight:600;text-align:left;min-height:32px" onclick={() => open(p)}>{p.name}</button>
          <div class="small muted">{catName.get(p.categoryId) ?? '—'} · {price(p.price)}</div>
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
          <label class="switch"><input type="checkbox" checked={sel.has(p.id)} onchange={() => toggle(p.id)} />Elegir<span class="sr-only"> {p.name}</span></label>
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
