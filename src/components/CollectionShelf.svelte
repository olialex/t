<script lang="ts">
  import { onMount } from 'svelte';
  import ProductCard from './ProductCard.svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { MerchandisingConfig, MoneyConfig, Product } from '../types.ts';
  import { plural } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';
  import {
    SLIDER_DESKTOP_BREAKPOINT,
    SLIDER_MAX_SLIDES,
    buildCollectionSlides,
    createCarouselController,
    sliderGroupSize,
  } from '../lib/slider.ts';

  /**
   * Slider por grupos para colecciones:
   *  - Escritorio (>= 860 px): 4 espacios por slide.
   *  - Móvil (< 860 px): 2 espacios por slide.
   *  - Si todos caben en números pares (<= 5 slides), se muestran completos sin «Ver más»;
   *    si hay cantidad impar (>= 3) o exceden los 5 slides, se muestra la card «Ver más».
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
    merchandising,
  }: {
    id: string;
    title: string;
    kicker?: string;
    subtitle?: string;
    slug: string;
    products: Product[];
    total?: number;
    money: MoneyConfig;
    base: string;
    merchandising?: MerchandisingConfig;
  } = $props();

  const count = $derived(total ?? products.length);
  const urls = $derived(makeUrls(base));
  const href = $derived(urls.collection(slug));

  let isDesktop = $state(true);
  let activeSlide = $state(0);
  let track: HTMLElement | undefined = $state();

  const groupSize = $derived(sliderGroupSize(isDesktop));
  const slides = $derived(buildCollectionSlides(products, groupSize, SLIDER_MAX_SLIDES, count));
  const hasMoreCard = $derived(slides.some((row) => row.some((c) => c.kind === 'more')));
  const totalSlides = $derived(slides.length);
  const canPrev = $derived(activeSlide > 0);
  const canNext = $derived(activeSlide < totalSlides - 1);

  const carousel = createCarouselController({
    slideSelector: ':scope > .pager-slide',
    wrap: false,
    getTotal: () => totalSlides,
    getIndex: () => activeSlide,
    setIndex: (next) => {
      activeSlide = next;
    },
  });

  $effect(() => carousel.attach(track));

  onMount(() => {
    const mq = window.matchMedia(`(min-width: ${SLIDER_DESKTOP_BREAKPOINT}px)`);
    const syncMedia = () => {
      const next = mq.matches;
      if (next !== isDesktop) {
        isDesktop = next;
        carousel.reset();
      }
    };
    isDesktop = mq.matches;
    mq.addEventListener('change', syncMedia);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(carousel.onScroll) : undefined;
    if (track) ro?.observe(track);
    return () => {
      carousel.destroy();
      mq.removeEventListener('change', syncMedia);
      ro?.disconnect();
    };
  });
</script>

<section class="shelf" aria-labelledby={`shelf-${id}`}>
  <div class="shelf-head">
    <div>
      {#if kicker}<p class="kicker">{kicker} · {plural(count, 'producto', 'productos')}</p>{/if}
      <h3 id={`shelf-${id}`} class="shelf-title">{title}</h3>
      {#if subtitle}<p class="muted">{subtitle}</p>{/if}
    </div>
    {#if hasMoreCard}
      <a class="link-arrow link-arrow--discreet" {href} aria-label={`Ver más de ${title}`} title={`Ver ${title}`}>
        <span class="sr-only">Ver más de {title}</span>
        <Icon name="arrow" size={18} />
      </a>
    {/if}
  </div>

  <div class="pager-viewport" use:revealArrows>
    <!-- tabindex=0: permite avanzar entre grupos con las flechas del teclado o gesto horizontal -->
    <div
      class="pager-track"
      bind:this={track}
      onscroll={carousel.onScroll}
      onscrollend={carousel.onScrollEnd}
      onkeydown={carousel.onKeyDown}
      role="region"
      aria-roledescription="carrusel"
      aria-label={`Slider de ${title}`}
      tabindex="0"
    >
      {#each slides as group, slideIndex (`${groupSize}-${slideIndex}`)}
        <div class="pager-slide" aria-label={`Grupo ${slideIndex + 1} de ${totalSlides}`}>
          <div class="pager-grid">
            {#each group as cell, i (cell.kind === 'product' ? cell.product.id : `more-${slideIndex}`)}
              <div class="pager-cell">
                {#if cell.kind === 'product'}
                  <ProductCard product={cell.product} {money} {base} {merchandising} eager={slideIndex === 0 && i < 2} />
                {:else}
                  <a class="pager-more-card" {href} aria-label={`Ver todos los productos de ${title}`}>
                    <span class="pager-more-visual">
                      <span class="pager-more-icon" aria-hidden="true">
                        <Icon name="arrow" size={22} />
                      </span>
                      <span class="pager-more-kicker">{plural(count, 'producto', 'productos')}</span>
                      <strong class="pager-more-title">Ver más</strong>
                      <span class="pager-more-cta">
                        <span>Explorar colección</span>
                        <Icon name="right" size={15} />
                      </span>
                    </span>
                  </a>
                {/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>

    {#if totalSlides > 1}
      <button
        type="button"
        class="pager-arrow pager-arrow--prev"
        aria-label={`Slide anterior de ${title}`}
        disabled={!canPrev}
        onclick={() => carousel.goTo(activeSlide - 1)}
      >
        <Icon name="left" size={18} />
      </button>
      <button
        type="button"
        class="pager-arrow pager-arrow--next"
        aria-label={`Siguiente slide de ${title}`}
        disabled={!canNext}
        onclick={() => carousel.goTo(activeSlide + 1)}
      >
        <Icon name="right" size={18} />
      </button>
    {/if}
  </div>

  {#if totalSlides > 1}
    <div class="pager-dots" role="tablist" aria-label={`Páginas de ${title}`}>
      {#each Array.from({ length: totalSlides }) as _, i}
        <button
          type="button"
          class="pager-dot"
          aria-label={`Ir al slide ${i + 1} de ${totalSlides}`}
          aria-current={activeSlide === i ? 'true' : undefined}
          onclick={() => carousel.goTo(i)}
        ></button>
      {/each}
    </div>
  {/if}
</section>
