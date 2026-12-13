<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { Img } from '../types.ts';
  import { createCarouselController } from '../lib/slider.ts';

  let { images }: { images: Img[] } = $props();
  let index = $state(0);
  let track: HTMLDivElement | undefined = $state();

  const total = $derived(images.length);

  const carousel = createCarouselController({
    slideSelector: ':scope > .carousel-slide',
    wrap: true,
    getTotal: () => total,
    getIndex: () => index,
    setIndex: (next) => {
      index = next;
    },
  });

  $effect(() => carousel.attach(track));
  onMount(() => carousel.destroy);

  $effect(() => {
    if (index >= total && total > 0) index = 0;
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="about-carousel"
  use:revealArrows
  role="group"
  aria-roledescription="carrusel"
  aria-label="Galería de fotos"
  data-carousel-index={index}
  tabindex={total > 1 ? 0 : undefined}
  onkeydown={carousel.onKeyDown}
>
  <div class="carousel-track" bind:this={track} onscroll={carousel.onScroll} onscrollend={carousel.onScrollEnd}>
    {#each images as image, i (`${i}:${image.src}`)}
      <div class="carousel-slide">
        <img
          src={image.src}
          alt={image.alt || `Foto ${i + 1}`}
          width="800"
          height="800"
          loading={i === 0 ? 'eager' : 'lazy'}
          decoding="async"
        />
      </div>
    {/each}
  </div>

  {#if total > 1}
    <span class="carousel-counter" aria-hidden="true">{index + 1} / {total}</span>
    <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => carousel.goTo(index - 1)}>
      <Icon name="left" size={16} />
    </button>
    <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => carousel.goTo(index + 1)}>
      <Icon name="right" size={16} />
    </button>
    <div class="carousel-dots" role="tablist" aria-label="Elegir foto">
      {#each images as _, i}
        <button
          type="button"
          class="carousel-dot"
          aria-label={`Foto ${i + 1} de ${total}`}
          aria-current={i === index ? 'true' : undefined}
          onclick={() => carousel.goTo(i)}
        ></button>
      {/each}
    </div>
  {/if}
</div>
