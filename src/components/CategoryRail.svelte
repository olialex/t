<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import Icon from './Icon.svelte';
  import type { Category, CategoryVisual, Product } from '../types.ts';
  import { libSvg } from '../lib/svg.ts';
  import { nudgeOnView } from '../lib/scroll-hint.ts';
  import { buildCategoryTree, isOnSale } from '../lib/filters.ts';
  import { catalogReady, filters } from '../stores/index.ts';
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
  onMount(() => {
    const early = (window as unknown as { __listoCategoryVisuals?: typeof live }).__listoCategoryVisuals;
    if (early) live = early;
    const on = (e: Event) => (live = (e as CustomEvent).detail);
    window.addEventListener('listo:category-visuals', on);
    return () => window.removeEventListener('listo:category-visuals', on);
  });

  // Solo categorías PADRE: así la fila no se satura aunque haya muchas hijas.
  const parents = $derived(buildCategoryTree(categories, products));
  const hasOffers = $derived(products.some(isOnSale));

  let active = $state(initial);
  onMount(() => {
    const unsub = filters.subscribe((f) => (active = f.category));
    return unsub;
  });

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

  // Móvil: se avisa que hay más a la derecha (difuminado + botón «Ver más»); el CSS lo apaga en escritorio.
  let rail: HTMLElement | undefined = $state();
  let more = $state(false);
  function measure() {
    if (!rail) return;
    more = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4;
  }
  onMount(() => {
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    if (rail) ro?.observe(rail);
    return () => ro?.disconnect();
  });

  // Con JavaScript filtra aquí mismo; sin él (o para buscadores) cada categoría es una página real.
  function railHref(item: { id: string; slug?: string }): string {
    if (item.id === 'all') return urls.catalog();
    if (item.id === 'offers') return urls.catalog({ categoria: 'offers' });
    return urls.category(item.slug ?? item.id);
  }

  function select(event: MouseEvent, id: string) {
    // Si el catálogo ya está activo filtramos sin recargar; si no, el enlace navega normal.
    if (!get(catalogReady)) return;
    event.preventDefault();
    filters.update((f) => ({ ...f, category: id }));
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', '#catalogo');
  }
</script>

<div class="rail-wrap" data-more={more}>
  <ul class="rail" aria-label="Categorías" bind:this={rail} use:nudgeOnView onscroll={measure}>
    {#each items as item (item.id)}
      <li>
        <a
          class="rail-item"
          class:is-sale={item.id === 'offers'}
          href={railHref(item)}
          aria-current={active === item.id ? 'true' : undefined}
          onclick={(e) => select(e, item.id)}
        >
          <span class="rail-circle" class:has-image={!!item.image}>
            {#if item.image}
              <img src={item.image.src} alt="" width="60" height="60" loading="lazy" decoding="async" />
            {:else}
              <Icon name={item.icon} svg={item.svg} size={22} />
            {/if}
          </span>
          <span class="rail-label">{item.name}</span>
        </a>
      </li>
    {/each}
  </ul>
  <!-- Solo móvil: flecha discreta que lleva al catálogo completo y avisa que hay más categorías. -->
  <a class="rail-more" href={urls.catalog()} onclick={(e) => select(e, 'all')} aria-label="Ver todas las categorías" title="Ver todas las categorías">
    <span class="sr-only">Ver todas las categorías</span>
    <Icon name="right" size={16} />
  </a>
</div>
