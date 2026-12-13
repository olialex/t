<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { Img } from '../types.ts';
  import { uniqueGallery, type ProductBadge } from '../lib/product-presentation.ts';
  import { createCarouselController } from '../lib/slider.ts';

  /** Galería deslizable (gestos táctiles en móvil + miniaturas debajo en escritorio). */
  let {
    images,
    name,
    badge,
    discount = null,
    inStock = true,
    autoBadge = null,
  }: {
    images: Img[];
    name: string;
    badge?: string;
    discount?: number | null;
    inStock?: boolean;
    autoBadge?: ProductBadge | null;
  } = $props();

  let slide = $state(0);
  let track: HTMLDivElement | undefined = $state();

  const gallery = $derived(uniqueGallery(images));
  const total = $derived(gallery.length);

  const carousel = createCarouselController({
    slideSelector: ':scope > .carousel-slide',
    wrap: true,
    getTotal: () => total,
    getIndex: () => slide,
    setIndex: (next) => {
      slide = next;
    },
  });

  $effect(() => carousel.attach(track));
  onMount(() => carousel.destroy);
</script>

<div class="pdp-gallery" class:has-thumbs={total > 1}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="pm-viewport pdp-viewport"
    use:revealArrows
    role="group"
    aria-roledescription="carrusel"
    aria-label={`Fotos de ${name}`}
    tabindex={total > 1 ? 0 : undefined}
    onkeydown={carousel.onKeyDown}
  >
    {#if total > 0}
      <div class="carousel-track" bind:this={track} onscroll={carousel.onScroll} onscrollend={carousel.onScrollEnd}>
        {#each gallery as photo, i (`${i}:${photo.src}`)}
          <div class="carousel-slide">
            <img
              src={photo.src}
              alt={photo.alt || `${name}, foto ${i + 1}`}
              width="900"
              height="900"
              loading={i === 0 ? 'eager' : 'lazy'}
              fetchpriority={i === 0 ? 'high' : 'auto'}
              decoding="async"
            />
          </div>
        {/each}
      </div>
    {:else}
      <div class="pm-empty pdp-empty" aria-hidden="true">
        <Icon name="bag" size={44} />
      </div>
    {/if}

    {#if autoBadge}
      <span
        class="chip"
        class:chip--muted={autoBadge.kind === 'out'}
        class:chip--sale={autoBadge.kind === 'sale'}
        class:chip--new={autoBadge.kind === 'new'}
        class:chip--popular={autoBadge.kind === 'popular'}
      >
        {autoBadge.label}
      </span>
    {:else if !inStock}
      <span class="chip chip--muted">Agotado</span>
    {:else if discount}
      <span class="chip chip--sale">Oferta</span>
    {:else if badge}
      <span class="chip">{badge}</span>
    {/if}

    {#if total > 1}
      <span class="carousel-counter" aria-hidden="true">{slide + 1} / {total}</span>
      <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => carousel.goTo(slide - 1)}>
        <Icon name="left" size={16} />
      </button>
      <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => carousel.goTo(slide + 1)}>
        <Icon name="right" size={16} />
      </button>
      <div class="carousel-dots" role="tablist" aria-label="Elegir foto">
        {#each gallery as _, i}
          <button
            type="button"
            class="carousel-dot"
            aria-label={`Foto ${i + 1} de ${total}`}
            aria-current={i === slide ? 'true' : undefined}
            onclick={() => carousel.goTo(i)}
          ></button>
        {/each}
      </div>
    {/if}
  </div>

  {#if total > 1}
    <div class="thumbs pdp-thumbs" role="group" aria-label="Miniaturas del producto">
      {#each gallery as photo, i (`thumb:${i}:${photo.src}`)}
        <button
          type="button"
          class="thumb"
          aria-label={`Ver foto ${i + 1} de ${total}`}
          aria-current={i === slide ? 'true' : undefined}
          onclick={() => carousel.goTo(i)}
        >
          <img src={photo.thumb ?? photo.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
        </button>
      {/each}
    </div>
  {/if}
</div>
