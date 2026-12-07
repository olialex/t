<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { Category, CategoryVisual, Product } from '../types.ts';
  import { libSvg } from '../lib/svg.ts';
  import { buildCategoryTree, isOnSale } from '../lib/filters.ts';
  import { filters } from '../stores/index.ts';
  import { makeUrls } from '../lib/urls.ts';

  let {
    categories,
    products,
    initial = 'all',
    base,
    visuals: initialVisuals = {},
    icons: initialIcons = {},
  }: {
    categories: Category[];
    products: Product[];
    initial?: string;
    base: string;
    /** Foto o icono propio de cada categoría (clave = id). */
    visuals?: Record<string, CategoryVisual>;
    /** Biblioteca SVG ya limpia (slug → svg), solo los iconos usados. */
    icons?: Record<string, string>;
  } = $props();
  const urls = $derived(makeUrls(base));

  // Vista previa del panel: la configuración nueva llega por un evento (solo ocurre dentro del iframe de vista previa).
  let live = $state<{ visuals: Record<string, CategoryVisual>; icons: Record<string, string> } | null>(null);
  const visuals = $derived(live?.visuals ?? initialVisuals);
  const icons = $derived(live ? { ...initialIcons, ...live.icons } : initialIcons);

  // Solo categorías PADRE: así la fila no se satura aunque haya muchas hijas.
  const parents = $derived(buildCategoryTree(categories, products));
  const hasOffers = $derived(products.some(isOnSale));

  let active = $state(initial);
  let track: HTMLUListElement | undefined = $state();
  let canPrev = $state(false);
  let canNext = $state(false);

  interface RailItem { id: string; slug?: string; name: string; icon: string; svg?: string; image?: { src: string; alt: string } }

  // Prioridad de cada categoría: foto propia > icono de la biblioteca SVG > icono por nombre > «grid».
  function visualOf(p: Pick<Category, 'id' | 'icon'>): Pick<RailItem, 'icon' | 'svg' | 'image'> {
    const v = visuals[p.id];
    if (v?.image?.src) return { icon: 'grid', image: { src: v.image.thumb ?? v.image.src, alt: v.image.alt || '' } };
    const chosen = v?.icon ?? p.icon;
    const svg = libSvg(chosen, icons);
    return svg ? { icon: 'grid', svg } : { icon: chosen && !chosen.startsWith('lib:') ? chosen : 'grid' };
  }

  const items: RailItem[] = $derived([
    ...(hasOffers ? [{ id: 'offers', name: 'Ofertas', icon: 'tag' }] : []),
    { id: 'all', name: 'Todos', icon: 'grid' },
    ...parents.map((p) => ({ id: p.id, slug: p.slug, name: p.name, ...visualOf(p) })),
  ]);

  const showMore = $derived(items.length >= 5);

  function railHref(item: { id: string; slug?: string }): string {
    if (item.id === 'all') return urls.catalog();
    if (item.id === 'offers') return urls.catalog({ categoria: 'offers' });
    return urls.category(item.slug ?? item.id);
  }

  function syncArrows() {
    if (!track) return;
    const maxScroll = track.scrollWidth - track.clientWidth;
    canPrev = track.scrollLeft > 4;
    canNext = maxScroll > 4 && track.scrollLeft < maxScroll - 4;
  }

  function stepScroll(dir: -1 | 1) {
    if (!track) return;
    const amount = Math.max(180, Math.round(track.clientWidth * 0.65));
    track.scrollBy({ left: dir * amount, behavior: 'smooth' });
  }

  onMount(() => {
    const early = (window as unknown as { __listoCategoryVisuals?: typeof live }).__listoCategoryVisuals;
    if (early) live = early;
    const onVisuals = (e: Event) => (live = (e as CustomEvent).detail);
    window.addEventListener('listo:category-visuals', onVisuals);

    const unsub = filters.subscribe((f) => (active = f.category));

    syncArrows();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncArrows) : undefined;
    if (track) ro?.observe(track);

    return () => {
      window.removeEventListener('listo:category-visuals', onVisuals);
      unsub();
      ro?.disconnect();
    };
  });
</script>

<nav class="rail-wrap" aria-label="Categorías" use:revealArrows>
  <ul class="rail-list" bind:this={track} onscroll={syncArrows}>
    {#each items as item (item.id)}
      <li class="rail-li">
        <a
          class="rail-item"
          class:is-sale={item.id === 'offers'}
          href={railHref(item)}
          aria-current={active === item.id ? 'true' : undefined}
        >
          <span class="rail-circle" class:has-image={!!item.image}>
            {#if item.image}
              <img src={item.image.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
            {:else}
              <Icon name={item.icon} svg={item.svg} size={22} />
            {/if}
          </span>
          <span class="rail-label">{item.name}</span>
        </a>
      </li>
    {/each}

    {#if showMore}
      <li class="rail-li">
        <a class="rail-item rail-item--more" href={urls.catalog()}>
          <span class="rail-circle rail-circle--more">
            <Icon name="arrow" size={20} />
          </span>
          <span class="rail-label">Ver más</span>
        </a>
      </li>
    {/if}
  </ul>

  {#if canPrev}
    <button type="button" class="pager-arrow pager-arrow--prev rail-arrow" aria-label="Categorías anteriores" onclick={() => stepScroll(-1)}>
      <Icon name="left" size={18} />
    </button>
  {/if}
  {#if canNext}
    <button type="button" class="pager-arrow pager-arrow--next rail-arrow" aria-label="Siguientes categorías" onclick={() => stepScroll(1)}>
      <Icon name="right" size={18} />
    </button>
  {/if}
</nav>
