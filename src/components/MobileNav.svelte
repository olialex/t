<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import SearchInput from './SearchInput.svelte';
  import type { Category, MerchandisingConfig, MoneyConfig, Product } from '../types.ts';
  import { buildCategoryTree, searchCatalogPreview } from '../lib/filters.ts';
  import { formatPrice, formatSecondary, plural } from '../lib/format.ts';
  import { uniqueGallery } from '../lib/product-presentation.ts';
  import { cartCount, catalogReady, closePanel, filters, openPanel, panel } from '../stores/index.ts';
  import { makeUrls } from '../lib/urls.ts';

  let {
    storeName,
    products = [],
    categories = [],
    money,
    searchPlaceholder = 'Buscar productos…',
    path,
    base,
    merchandising,
  }: {
    storeName: string;
    products?: Product[];
    categories?: Category[];
    money: MoneyConfig;
    searchPlaceholder?: string;
    path: string;
    base: string;
    merchandising?: MerchandisingConfig;
  } = $props();

  const urls = $derived(makeUrls(base));
  // Ruta sin el prefijo del comercio (/demo/colecciones -> /colecciones)
  const rel = $derived(urls.strip(path));

  // Para marcar "Catálogo" como activo cuando la URL tiene #catalogo.
  let hash = $state('');
  onMount(() => {
    hash = location.hash;
    const update = () => (hash = location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  });

  const onHome = $derived(rel === '/');
  const onCollections = $derived(rel.startsWith('/colecciones'));
  const onCatalog = $derived((onHome && hash === '#catalogo') || rel.startsWith('/catalogo'));

  let query = $state('');
  let searchInputEl: HTMLInputElement | undefined = $state();

  const preview = $derived(searchCatalogPreview(products, categories, query, 8, merchandising));
  const topCategories = $derived(buildCategoryTree(categories, products).slice(0, 6));

  $effect(() => {
    if ($panel !== 'search') return;
    untrack(() => {
      if ($catalogReady && !query && $filters.query) {
        query = $filters.query;
      }
    });
    void tick().then(() => searchInputEl?.focus());
  });

  function goToCatalogSearch() {
    const q = query.trim();
    if ($catalogReady && document.getElementById('catalogo')) {
      filters.update((f) => ({ ...f, query: q }));
      closePanel();
      requestAnimationFrame(() => {
        document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
      });
      return;
    }
    const target = q ? `${urls.catalog()}?q=${encodeURIComponent(q)}` : urls.catalog();
    closePanel();
    location.href = target;
  }

  function submitSearch(e: SubmitEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    goToCatalogSearch();
  }
</script>

<nav class="bottom-nav" aria-label="Navegación móvil">
  <a href={urls.home()} class="bn-item" aria-current={onHome && !onCatalog ? 'page' : undefined}>
    <Icon name="home" /><span>Inicio</span>
  </a>
  <a href={urls.catalog()} class="bn-item" aria-current={onCatalog ? 'page' : undefined}>
    <Icon name="grid" /><span>Catálogo</span>
  </a>
  <button type="button" class="bn-item" aria-haspopup="dialog" onclick={() => openPanel('cart')}>
    <span class="bn-icon">
      <Icon name="bag" />
      {#if $cartCount > 0}<span class="bn-badge" aria-hidden="true">{$cartCount}</span>{/if}
    </span>
    <span>Bolsa<span class="sr-only">, {$cartCount} productos</span></span>
  </button>
  <a href={urls.collections()} class="bn-item" aria-current={onCollections ? 'page' : undefined}>
    <Icon name="sparkles" /><span>Colecciones</span>
  </a>
  <button
    type="button"
    class="bn-item"
    aria-haspopup="dialog"
    aria-expanded={$panel === 'search'}
    onclick={() => openPanel('search')}
  >
    <Icon name="search" /><span>Buscar</span>
  </button>
</nav>

<Dialog id="search" variant="sheet" label={`Buscar en ${storeName}`}>
  <header class="dlg-head bn-search-head">
    <SearchInput
      id="bn-search-input"
      label={`Buscar en ${storeName}`}
      placeholder={searchPlaceholder || 'Buscar productos…'}
      className="bn-search-form"
      bind:value={query}
      bind:inputEl={searchInputEl}
      clearable={true}
      onsubmit={submitSearch}
    />
    <button type="button" class="icon-btn" aria-label="Cerrar buscador" onclick={closePanel}>
      <Icon name="close" />
    </button>
  </header>

  <div class="dlg-body bn-search-body">
    {#if !preview.hasQuery}
      {#if topCategories.length > 0}
        <div class="bn-search-section">
          <p class="bn-search-kicker">Categorías</p>
          <div class="chips">
            {#each topCategories as cat (cat.id)}
              <a class="chip-btn bn-cat-chip" href={urls.category(cat.slug)} onclick={closePanel}>
                {cat.name}
              </a>
            {/each}
          </div>
        </div>
      {/if}

      {#if preview.items.length > 0}
        <div class="bn-search-section">
          <p class="bn-search-kicker">Recomendados</p>
          <ul class="bn-search-list">
            {#each preview.items as p (p.id)}
              {@const img = uniqueGallery(p.gallery, p.image)[0]}
              {@const sec = formatSecondary(p.price, money)}
              <li>
                <a class="bn-search-item" href={urls.product(p.slug)} onclick={closePanel}>
                  {#if img}
                    <img src={img.thumb ?? img.src} alt="" width="52" height="52" loading="lazy" />
                  {:else}
                    <span class="bn-search-thumb-empty" aria-hidden="true"><Icon name="bag" size={20} /></span>
                  {/if}
                  <span class="bn-search-info">
                    <span class="bn-search-name">{p.name}</span>
                    <span class="bn-search-meta">
                      <strong>{formatPrice(p.price, money)}</strong>
                      {#if sec}<span class="muted">{sec}</span>{/if}
                    </span>
                  </span>
                  <Icon name="right" size={16} />
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {:else}
      <p class="muted small bn-search-count" aria-live="polite">
        {plural(preview.total, 'resultado', 'resultados')} para «{query.trim()}»
      </p>

      {#if preview.total === 0}
        <div class="empty-box bn-search-empty">
          <h3>No encontramos productos</h3>
          <p class="muted small">Prueba con otra palabra o explora el catálogo completo.</p>
          <button
            type="button"
            class="btn btn--soft"
            onclick={() => {
              query = '';
              searchInputEl?.focus();
            }}
          >
            Limpiar búsqueda
          </button>
        </div>
      {:else}
        <ul class="bn-search-list">
          {#each preview.items as p (p.id)}
            {@const img = uniqueGallery(p.gallery, p.image)[0]}
            {@const sec = formatSecondary(p.price, money)}
            <li>
              <a class="bn-search-item" href={urls.product(p.slug)} onclick={closePanel}>
                {#if img}
                  <img src={img.thumb ?? img.src} alt="" width="52" height="52" loading="lazy" />
                {:else}
                  <span class="bn-search-thumb-empty" aria-hidden="true"><Icon name="bag" size={20} /></span>
                {/if}
                <span class="bn-search-info">
                  <span class="bn-search-name">{p.name}</span>
                  <span class="bn-search-meta">
                    <strong>{formatPrice(p.price, money)}</strong>
                    {#if sec}<span class="muted">{sec}</span>{/if}
                    {#if !p.inStock}<span class="bn-search-out">Agotado</span>{/if}
                  </span>
                </span>
                <Icon name="right" size={16} />
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>

  <footer class="dlg-foot">
    {#if preview.hasQuery && preview.total > 0}
      <button type="button" class="btn btn--block" onclick={goToCatalogSearch}>
        Ver {plural(preview.total, 'resultado', 'resultados')} en el catálogo
      </button>
    {:else}
      <a class="btn btn--soft btn--block" href={urls.catalog()} onclick={closePanel}>
        Explorar todo el catálogo
      </a>
    {/if}
  </footer>
</Dialog>
