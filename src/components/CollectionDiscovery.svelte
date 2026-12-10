<script lang="ts">
  import { onMount } from 'svelte';
  import ProductCard from './ProductCard.svelte';
  import Icon from './Icon.svelte';
  import type { MerchandisingConfig, MoneyConfig, Product } from '../types.ts';
  import { DISCOVERY_BATCH_SIZE, sliceDiscoveryFeed } from '../lib/collection-discovery.ts';
  import { NEWS_LIMIT } from '../lib/collections.ts';
  import { plural } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';

  let {
    collectionTitle,
    collectionCount,
    isNewsAuto = false,
    recommended,
    money,
    base,
    hasOtherCollections = false,
    merchandising,
  }: {
    collectionTitle: string;
    collectionCount: number;
    isNewsAuto?: boolean;
    recommended: Product[];
    money: MoneyConfig;
    base: string;
    hasOtherCollections?: boolean;
    merchandising?: MerchandisingConfig;
  } = $props();

  const urls = $derived(makeUrls(base));

  let visibleCount = $state(DISCOVERY_BATCH_SIZE);
  let loadingMore = $state(false);
  let sentinel: HTMLElement | undefined = $state();

  const feed = $derived(sliceDiscoveryFeed(recommended, visibleCount, DISCOVERY_BATCH_SIZE));

  function loadMore() {
    if (!feed.hasMore || loadingMore) return;
    loadingMore = true;
    visibleCount += DISCOVERY_BATCH_SIZE;
    queueMicrotask(() => {
      loadingMore = false;
    });
  }

  onMount(() => {
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMore();
        }
      },
      { rootMargin: '280px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  });
</script>

<!-- Aviso explícito de fin de colección -->
<div class="coll-end" role="region" aria-label={`Fin de la colección ${collectionTitle}`}>
  <div class="coll-end-badge">
    <Icon name="check" size={15} />
    <span>Fin de la colección</span>
  </div>
  <h2 class="coll-end-title">Has llegado al final de «{collectionTitle}»</h2>
  <p class="muted coll-end-desc">
    Viste los {plural(collectionCount, 'producto', 'productos')} de esta selección{#if isNewsAuto && collectionCount >= NEWS_LIMIT}{' '}(límite de {NEWS_LIMIT} artículos recientes){/if}.
    {#if recommended.length > 0}
      Sigue bajando para descubrir más opciones de la tienda o explora todo el catálogo.
    {:else}
      Puedes buscar o filtrar entre todos los artículos en el catálogo completo.
    {/if}
  </p>
  <div class="coll-end-actions">
    <a class="btn" href={urls.catalog()}>
      <span>Ver todo el catálogo</span>
      <Icon name="arrow" size={16} />
    </a>
    {#if hasOtherCollections}
      <a class="btn btn--soft" href={urls.collections()}>Otras colecciones</a>
    {/if}
  </div>
</div>

<!-- Scroll infinito con sugerencias del resto del catálogo -->
{#if recommended.length > 0}
  <section class="coll-discovery" aria-labelledby="discovery-heading">
    <div class="coll-discovery-head">
      <p class="kicker">Del catálogo</p>
      <h2 id="discovery-heading" class="section-title">Esto te puede interesar</h2>
      <p class="muted">
        {plural(recommended.length, 'opción adicional disponible', 'opciones adicionales disponibles')} en la tienda.
      </p>
    </div>

    <div class="grid">
      {#each feed.visible as product (product.id)}
        <ProductCard {product} {money} {base} {merchandising} />
      {/each}
    </div>

    {#if feed.hasMore}
      <div class="more discovery-sentinel" bind:this={sentinel}>
        <p class="muted small" aria-live="polite">
          Mostrando {feed.shown} de {feed.total} sugerencias
        </p>
        <button type="button" class="btn btn--soft" onclick={loadMore}>
          Mostrar más ({Math.min(DISCOVERY_BATCH_SIZE, feed.remaining)})
        </button>
      </div>
    {:else}
      <div class="discovery-done">
        <p class="muted small">
          Ya viste todas las sugerencias disponibles ({plural(feed.total, 'producto', 'productos')}).
        </p>
        <a class="btn" href={urls.catalog()}>
          <span>Ir al catálogo completo</span>
          <Icon name="arrow" size={16} />
        </a>
      </div>
    {/if}
  </section>
{/if}
