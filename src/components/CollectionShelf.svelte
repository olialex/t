<script lang="ts">
  import { onMount } from 'svelte';
  import ProductCard from './ProductCard.svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { MoneyConfig, Product } from '../types.ts';
  import { plural } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';
  import {
    SLIDER_DESKTOP_BREAKPOINT,
    SLIDER_MAX_SLIDES,
    chunkCompleteSlides,
    clampSlideIndex,
    nearestSlideIndex,
    sliderGroupSize,
  } from '../lib/slider.ts';

  /**
   * Slider por grupos para colecciones:
   *  - Escritorio (>= 860 px): 4 cards por slide.
   *  - Móvil (< 860 px): 2 cards por slide.
   *  - Máximo 5 slides completos + 1 último slide adicional solo con el botón «Ver más».
   *  - Grupos finales incompletos se descartan.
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
    products: Product[];
    total?: number;
    money: MoneyConfig;
    base: string;
  } = $props();

  const count = $derived(total ?? products.length);
  const urls = $derived(makeUrls(base));
  const href = $derived(urls.collection(slug));

  let isDesktop = $state(true);
  let activeSlide = $state(0);
  let track: HTMLElement | undefined = $state();
  let lockedTarget: number | null = null;
  let lockTimer: number | undefined;

  const groupSize = $derived(sliderGroupSize(isDesktop));
  const slides = $derived(chunkCompleteSlides(products, groupSize, SLIDER_MAX_SLIDES));
  const totalSlides = $derived(slides.length + 1);
  const canPrev = $derived(activeSlide > 0);
  const canNext = $derived(activeSlide < totalSlides - 1);

  function slideOffsets(): number[] {
    if (!track) return [];
    return Array.from(track.querySelectorAll<HTMLElement>(':scope > .pager-slide')).map((el) => el.offsetLeft);
  }

  function goTo(index: number) {
    if (!track) return;
    const clamped = clampSlideIndex(index, totalSlides, false);
    activeSlide = clamped;
    const offsets = slideOffsets();
    const left = offsets[clamped] ?? clamped * track.clientWidth;
    lockedTarget = clamped;
    window.clearTimeout(lockTimer);
    lockTimer = window.setTimeout(() => {
      lockedTarget = null;
    }, 650);
    track.scrollTo({ left, behavior: 'smooth' });
  }

  function onScroll() {
    if (!track || track.clientWidth <= 0) return;
    const offsets = slideOffsets();
    if (!offsets.length) return;
    if (lockedTarget !== null) {
      const targetLeft = offsets[lockedTarget] ?? lockedTarget * track.clientWidth;
      if (Math.abs(track.scrollLeft - targetLeft) <= 2) {
        lockedTarget = null;
        window.clearTimeout(lockTimer);
      }
      return;
    }
    const idx = nearestSlideIndex(track.scrollLeft, offsets);
    activeSlide = clampSlideIndex(idx, totalSlides, false);
  }

  function onScrollEnd() {
    lockedTarget = null;
    window.clearTimeout(lockTimer);
    onScroll();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(activeSlide + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(activeSlide - 1);
    }
  }

  onMount(() => {
    const mq = window.matchMedia(`(min-width: ${SLIDER_DESKTOP_BREAKPOINT}px)`);
    const syncMedia = () => {
      const next = mq.matches;
      if (next !== isDesktop) {
        isDesktop = next;
        activeSlide = 0;
        lockedTarget = null;
        if (track) track.scrollTo({ left: 0, behavior: 'auto' });
      }
    };
    isDesktop = mq.matches;
    mq.addEventListener('change', syncMedia);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onScroll) : undefined;
    if (track) ro?.observe(track);
    return () => {
      window.clearTimeout(lockTimer);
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
    <a class="link-arrow link-arrow--discreet" {href} aria-label={`Ver más de ${title}`} title={`Ver ${title}`}>
      <span class="sr-only">Ver más de {title}</span>
      <Icon name="arrow" size={18} />
    </a>
  </div>

  <div class="pager-viewport" use:revealArrows>
    <!-- tabindex=0: permite avanzar entre grupos con las flechas del teclado o gesto horizontal -->
    <div
      class="pager-track"
      bind:this={track}
      onscroll={onScroll}
      onscrollend={onScrollEnd}
      onkeydown={onKeyDown}
      role="region"
      aria-roledescription="carrusel"
      aria-label={`Slider de ${title}`}
      tabindex="0"
    >
      {#each slides as group, slideIndex (`${groupSize}-${slideIndex}`)}
        <div class="pager-slide" aria-label={`Grupo ${slideIndex + 1} de ${totalSlides}`}>
          <div class="pager-grid">
            {#each group as product, i (product.id)}
              <div class="pager-cell">
                <ProductCard {product} {money} {base} eager={slideIndex === 0 && i < 2} />
              </div>
            {/each}
          </div>
        </div>
      {/each}

      <div class="pager-slide pager-slide--more" aria-label={`Ver más de ${title}`}>
        <a class="btn pager-more-btn" {href}>
          <span>Ver más</span>
          <Icon name="arrow" size={16} />
        </a>
      </div>
    </div>

    {#if totalSlides > 1}
      <button
        type="button"
        class="pager-arrow pager-arrow--prev"
        aria-label={`Slide anterior de ${title}`}
        disabled={!canPrev}
        onclick={() => goTo(activeSlide - 1)}
      >
        <Icon name="left" size={18} />
      </button>
      <button
        type="button"
        class="pager-arrow pager-arrow--next"
        aria-label={`Siguiente slide de ${title}`}
        disabled={!canNext}
        onclick={() => goTo(activeSlide + 1)}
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
          onclick={() => goTo(i)}
        ></button>
      {/each}
    </div>
  {/if}
</section>
