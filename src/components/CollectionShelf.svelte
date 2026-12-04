<script lang="ts">
  import { onMount } from 'svelte';
  import ProductCard from './ProductCard.svelte';
  import Icon from './Icon.svelte';
  import type { MoneyConfig, Product } from '../types.ts';
  import { plural } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';
  import { nudgeOnView } from '../lib/scroll-hint.ts';

  /**
   * Fila de una colección.
   *  - Móvil: carrusel horizontal con aviso («Desliza») y borde difuminado mientras haya más.
   *  - Escritorio: cuadrícula de 4 columnas y 2 filas como máximo (lo decide el CSS, ver .shelf-track).
   */
  let {
    title,
    kicker,
    subtitle,
    slug,
    products,
    total,
    money,
    base,
    id,
  }: {
    id: string;
    title: string;
    kicker?: string;
    subtitle?: string;
    slug: string;
    /** Solo las primeras cards (el servidor no manda toda la colección al navegador). */
    products: Product[];
    /** Cuántos productos tiene la colección en total (para el texto «15 productos»). */
    total?: number;
    money: MoneyConfig;
    base: string;
  } = $props();

  /** En móvil no tiene sentido cargar decenas de cards: las primeras 10 y el enlace «Ver colección». */
  const MOBILE_MAX = 10;
  const shown = $derived(products.slice(0, MOBILE_MAX));
  const count = $derived(total ?? products.length);
  const urls = $derived(makeUrls(base));
  const href = $derived(urls.collection(slug));
  const catalogHref = $derived(urls.catalog());
  const DESKTOP_MAX = 8;

  let track: HTMLElement | undefined = $state();
  // Al cargar se asume que hay más para ver; onMount lo corrige midiendo.
  let more = $state(true);
  let started = $state(false);

  function measure() {
    if (!track) return;
    more = track.scrollLeft + track.clientWidth < track.scrollWidth - 4;
    if (track.scrollLeft > 8) started = true;
  }

  onMount(() => {
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    if (track) ro?.observe(track);
    return () => ro?.disconnect();
  });
</script>

<section class="shelf" data-more={more} aria-labelledby={`shelf-${id}`}>
  <div class="shelf-head">
    <div>
      {#if kicker}<p class="kicker">{kicker} · {plural(count, 'producto', 'productos')}</p>{/if}
      <h3 id={`shelf-${id}`} class="shelf-title">{title}</h3>
      {#if subtitle}<p class="muted">{subtitle}</p>{/if}
    </div>
    <a class="link-arrow link-arrow--discreet" {href} aria-label={`Ver más de ${title}`} title={`Ver ${title}`}>
      <span class="sr-only">Ver más de {title}</span>
      <Icon name="arrow" size={18} />
    </a>
  </div>

  {#if more && !started}
    <!-- Solo para quien ve la pantalla: el carrusel ya se puede recorrer con teclado (tabindex) y lector de pantalla. -->
    <p class="shelf-hint" aria-hidden="true">Desliza para ver más <Icon name="right" size={16} /></p>
  {/if}

  <!-- tabindex=0: permite desplazar con las flechas del teclado -->
  <div class="shelf-track" bind:this={track} use:nudgeOnView onscroll={measure} role="region" aria-label={`Carrusel: ${title}`} tabindex="0">
    {#each shown as product, i (product.id)}
      <div class="shelf-item"><ProductCard {product} {money} {base} eager={i < 2} /></div>
    {/each}
    <div class="shelf-end">
      <span class="shelf-end-count">
        {count > shown.length ? `Mostrando ${shown.length} de ${count}` : 'Fin de la colección'}
      </span>
      <span class="shelf-end-title">{title}</span>
      <a class="link-arrow shelf-end-cta" {href}>
        <span>{count > shown.length ? 'Ver colección completa' : 'Ver más sugerencias'}</span>
        <Icon name="arrow" size={15} />
      </a>
      <a class="shelf-end-cat" href={catalogHref}>Ir al catálogo</a>
    </div>
  </div>

  <div class="shelf-foot">
    <span class="muted small">
      {#if count > DESKTOP_MAX}
        Mostrando {DESKTOP_MAX} de {plural(count, 'producto', 'productos')} en {title}
      {:else}
        Fin de {title} · {plural(count, 'producto', 'productos')}
      {/if}
    </span>
    <div class="shelf-foot-links">
      <a class="link-arrow" {href}>
        {count > DESKTOP_MAX ? 'Ver toda la colección' : 'Esto te puede interesar'}
      </a>
      <a class="link-arrow link-arrow--muted" href={catalogHref}>Ver catálogo</a>
    </div>
  </div>
</section>
