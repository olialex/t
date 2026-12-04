<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Img } from '../types.ts';
  import { uniqueGallery } from '../lib/product-presentation.ts';

  /** Galería deslizable (gestos táctiles en móvil + miniaturas en escritorio). */
  let {
    images,
    name,
    badge,
    discount = null,
    inStock = true,
  }: {
    images: Img[];
    name: string;
    badge?: string;
    discount?: number | null;
    inStock?: boolean;
  } = $props();

  let slide = $state(0);
  let track: HTMLDivElement | undefined = $state();

  const gallery = $derived(uniqueGallery(images));
  const total = $derived(gallery.length);

  function onScroll() {
    if (!track || track.clientWidth <= 0) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next !== slide && next >= 0 && next < total) slide = next;
  }

  function goToSlide(index: number) {
    if (total <= 1) return;
    const target = ((index % total) + total) % total;
    slide = target;
    if (track && track.clientWidth > 0) {
      track.scrollTo({ left: target * track.clientWidth, behavior: 'smooth' });
    }
  }
</script>

<div class="pdp-gallery">
  <div class="pm-viewport pdp-viewport" role="group" aria-roledescription="carrusel" aria-label={`Fotos de ${name}`}>
    {#if total > 0}
      <div class="carousel-track" bind:this={track} onscroll={onScroll}>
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

    {#if !inStock}
      <span class="chip chip--muted">Agotado</span>
    {:else if discount}
      <span class="chip chip--sale">-{discount}%</span>
    {:else if badge}
      <span class="chip">{badge}</span>
    {/if}

    {#if total > 1}
      <span class="carousel-counter" aria-hidden="true">{slide + 1} / {total}</span>
      <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => goToSlide(slide - 1)}>
        <Icon name="left" size={16} />
      </button>
      <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => goToSlide(slide + 1)}>
        <Icon name="right" size={16} />
      </button>
      <div class="carousel-dots" role="tablist" aria-label="Elegir foto">
        {#each gallery as _, i}
          <button
            type="button"
            class="carousel-dot"
            aria-label={`Foto ${i + 1} de ${total}`}
            aria-current={i === slide ? 'true' : undefined}
            onclick={() => goToSlide(i)}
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
          onclick={() => goToSlide(i)}
        >
          <img src={photo.thumb ?? photo.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
        </button>
      {/each}
    </div>
  {/if}
</div>
