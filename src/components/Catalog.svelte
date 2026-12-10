<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import ProductCard from './ProductCard.svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import SearchInput from './SearchInput.svelte';
  import PriceRangeFilter from './PriceRangeFilter.svelte';
  import type { Category, Filters, MerchandisingConfig, MoneyConfig, Product } from '../types.ts';
  import {
    DEFAULT_FILTERS,
    SORT_OPTIONS,
    buildCategoryTree,
    categoryLabel,
    countActiveFilters,
    filtersToParams,
    resolveCatalogView,
    type CategoryNode,
  } from '../lib/filters.ts';
  import { formatPrice, plural } from '../lib/format.ts';
  import { catalogReady, closePanel, filters, openPanel, panel } from '../stores/index.ts';

  let {
    products,
    categories,
    money,
    initial,
    kicker,
    title,
    searchPlaceholder,
    base,
    merchandising,
  }: {
    products: Product[];
    categories: Category[];
    money: MoneyConfig;
    initial: Filters;
    kicker?: string;
    title: string;
    searchPlaceholder: string;
    base: string;
    merchandising?: MerchandisingConfig;
  } = $props();

  const PAGE_SIZE = 24;

  // Antes de hidratar usamos `initial` (viene de la URL y se ve igual en el servidor).
  let mounted = $state(false);
  const current: Filters = $derived(mounted ? $filters : initial);

  const tree = $derived(buildCategoryTree(categories, products));
  const catalogView = $derived(resolveCatalogView(products, categories, current, merchandising));
  const pricePool = $derived(catalogView.pricePool);
  const bounds = $derived(catalogView.bounds);
  const results = $derived(catalogView.results);
  const activeCount = $derived(countActiveFilters(current));
  const dirty = $derived(activeCount > 0 || current.query.trim().length > 0);
  const priceScopeLabel = $derived(current.category === 'all' ? 'toda la tienda' : categoryLabel(categories, current.category));

  let visibleCount = $state(PAGE_SIZE);
  const visible = $derived(results.slice(0, visibleCount));

  // Categoría padre abierta dentro del drawer.
  let openParent: string | null = $state(null);

  onMount(() => {
    filters.set({ ...initial });
    mounted = true;
    catalogReady.set(true);
    return () => catalogReady.set(false);
  });

  // Al cambiar cualquier filtro volvemos a la primera "página" y sincronizamos la URL sin saturar el historial.
  $effect(() => {
    const f = current;
    untrack(() => (visibleCount = PAGE_SIZE));
    if (!mounted) return;
    const qs = filtersToParams(f).toString();
    const nextUrl = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`;
    const timer = setTimeout(() => {
      try {
        history.replaceState(null, '', nextUrl);
      } catch {
        /* ignore browser rate-limits */
      }
    }, 120);
    return () => clearTimeout(timer);
  });

  // Al abrir el drawer, desplegamos la categoría activa.
  $effect(() => {
    if ($panel !== 'filters') return;
    const active = current.category;
    const parent = tree.find((n) => n.id === active || containsNode(n, active));
    openParent = parent?.id ?? null;
  });

  function containsNode(node: CategoryNode, id: string): boolean {
    return node.children.some((c) => c.id === id || containsNode(c, id));
  }

  function patch(partial: Partial<Filters>) {
    filters.update((f) => ({ ...f, ...partial }));
  }
  function reset() {
    filters.set({ ...DEFAULT_FILTERS });
  }

  const summary = $derived(
    current.query.trim()
      ? `${plural(results.length, 'resultado', 'resultados')} para «${current.query.trim()}»`
      : `${plural(results.length, 'producto', 'productos')}`,
  );
</script>

<div class="catalog-tools">
  <SearchInput
    id="cat-search"
    label="Buscar en el catálogo"
    placeholder={searchPlaceholder}
    value={current.query}
    clearable={true}
    oninput={(query) => patch({ query })}
  />
  <button
    type="button"
    class="btn btn--soft filter-btn"
    aria-haspopup="dialog"
    aria-label={activeCount > 0 ? `Filtros (${activeCount} activos)` : 'Filtros'}
    onclick={() => openPanel('filters')}
  >
    <Icon name="filter" size={18} />
    <span class="filter-btn-label">Filtros</span>
    {#if activeCount > 0}<span class="count" aria-hidden="true">{activeCount}</span>{/if}
  </button>
</div>

<div class="status" aria-live="polite">
  <p class="muted small">{summary}</p>
  {#if dirty}
    <ul class="chips" aria-label="Filtros activos">
      {#if current.category !== 'all'}
        <li><button type="button" class="chip-btn" onclick={() => patch({ category: 'all' })}>{categoryLabel(categories, current.category)} <Icon name="close" size={14} /><span class="sr-only">Quitar filtro</span></button></li>
      {/if}
      {#if current.onlyOffers}
        <li><button type="button" class="chip-btn" onclick={() => patch({ onlyOffers: false })}>En oferta <Icon name="close" size={14} /><span class="sr-only">Quitar filtro</span></button></li>
      {/if}
      {#if current.onlyInStock}
        <li><button type="button" class="chip-btn" onclick={() => patch({ onlyInStock: false })}>Disponibles <Icon name="close" size={14} /><span class="sr-only">Quitar filtro</span></button></li>
      {/if}
      {#if current.minPrice !== null || current.maxPrice !== null}
        <li><button type="button" class="chip-btn" onclick={() => patch({ minPrice: null, maxPrice: null })}>
          {formatPrice(current.minPrice ?? bounds.min, money)} – {formatPrice(current.maxPrice ?? bounds.max, money)} <Icon name="close" size={14} /><span class="sr-only">Quitar filtro</span>
        </button></li>
      {/if}
      <li><button type="button" class="link-btn" onclick={reset}>Limpiar todo</button></li>
    </ul>
  {/if}
</div>

{#if results.length === 0}
  <div class="empty-box">
    <h3>No encontramos productos así</h3>
    <p class="muted">Prueba con otra palabra o quita algún filtro.</p>
    <button type="button" class="btn" onclick={reset}>Ver todo el catálogo</button>
  </div>
{:else}
  <div class="grid">
    {#each visible as product (product.id)}
      <ProductCard {product} {money} {base} {merchandising} />
    {/each}
  </div>
  {#if results.length > visible.length}
    <div class="more">
      <p class="muted small">Mostrando {visible.length} de {results.length}</p>
      <button type="button" class="btn btn--soft" onclick={() => (visibleCount += PAGE_SIZE)}>Mostrar más</button>
    </div>
  {/if}
{/if}

<!-- ============ DRAWER DE FILTROS ============ -->
<Dialog id="filters" variant="right" label="Filtros y orden">
  <header class="dlg-head">
    <div>
      <p class="kicker">Catálogo</p>
      <h2>Filtros y orden</h2>
    </div>
    <button type="button" class="icon-btn" aria-label="Cerrar filtros" onclick={closePanel}>
      <Icon name="close" />
    </button>
  </header>

  <div class="dlg-body">
    <fieldset class="f-section">
      <legend>Ordenar por</legend>
      <div class="choices choices--grid">
        {#each SORT_OPTIONS as option}
          <label class="choice choice--pill">
            <input type="radio" name="sort" value={option.id} checked={current.sort === option.id} onchange={() => patch({ sort: option.id })} />
            <span>{option.label}</span>
          </label>
        {/each}
      </div>
    </fieldset>

    <section class="f-section" aria-labelledby="f-cats">
      <h3 id="f-cats" class="f-title">Categorías</h3>
      <ul class="tree">
        <li>
          <button type="button" class="tree-btn" class:is-active={current.category === 'all'} aria-pressed={current.category === 'all'} onclick={() => patch({ category: 'all' })}>
            <span>Todas</span><span class="tree-count">{products.length}</span>
          </button>
        </li>
        {#each tree as parent (parent.id)}
          {@const expanded = openParent === parent.id}
          <li class="tree-group" class:is-open={expanded}>
            <div class="tree-parent">
              <button type="button" class="tree-btn" class:is-active={current.category === parent.id} aria-pressed={current.category === parent.id} onclick={() => patch({ category: parent.id })}>
                <span>{parent.name}</span><span class="tree-count">{parent.count}</span>
              </button>
              {#if parent.children.length > 0}
                <button
                  type="button"
                  class="icon-btn icon-btn--sm tree-toggle"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Ocultar' : 'Mostrar'} subcategorías de ${parent.name}`}
                  onclick={() => (openParent = expanded ? null : parent.id)}
                >
                  <Icon name="down" size={16} />
                </button>
              {/if}
            </div>
            {#if expanded && parent.children.length > 0}
              <ul class="tree-children">
                {#each parent.children as child (child.id)}
                  <li>
                    <button type="button" class="tree-btn tree-btn--child" class:is-active={current.category === child.id} aria-pressed={current.category === child.id} onclick={() => patch({ category: child.id })}>
                      <span>{child.name}</span><span class="tree-count">{child.count}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ul>
    </section>

    <PriceRangeFilter
      products={pricePool}
      {money}
      minPrice={current.minPrice}
      maxPrice={current.maxPrice}
      scopeLabel={priceScopeLabel}
      onChange={(next) => patch(next)}
    />

    <section class="f-section" aria-label="Más filtros">
      <label class="switch">
        <input type="checkbox" role="switch" checked={current.onlyOffers} onchange={(e) => patch({ onlyOffers: e.currentTarget.checked })} />
        <span>Solo ofertas</span>
      </label>
      <label class="switch">
        <input type="checkbox" role="switch" checked={current.onlyInStock} onchange={(e) => patch({ onlyInStock: e.currentTarget.checked })} />
        <span>Solo disponibles</span>
      </label>
    </section>
  </div>

  <footer class="dlg-foot dlg-foot--row">
    <button type="button" class="btn btn--ghost" disabled={!dirty} onclick={reset}>Limpiar</button>
    <button
      type="button"
      class="btn btn--grow"
      onclick={() => {
        closePanel();
        document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
      }}
    >
      Ver {plural(results.length, 'producto', 'productos')}
    </button>
  </footer>
</Dialog>
