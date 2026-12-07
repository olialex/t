<script lang="ts">
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { Img } from '../types.ts';

  let { images }: { images: Img[] } = $props();
  let index = $state(0);
  let track: HTMLDivElement | undefined = $state();

  const total = $derived(images.length);

  $effect(() => {
    if (index >= total && total > 0) index = 0;
  });

  function onScroll() {
    if (!track || track.clientWidth <= 0) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next !== index && next >= 0 && next < total) {
      index = next;
    }
  }

  function goToSlide(targetIndex: number) {
    if (total <= 1) return;
    const target = ((targetIndex % total) + total) % total;
    index = target;
    if (track && track.clientWidth > 0) {
      track.scrollTo({ left: target * track.clientWidth, behavior: 'smooth' });
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (total <= 1) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goToSlide(index + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goToSlide(index - 1);
    }
  }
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
  onkeydown={onKeydown}
>
  <div class="carousel-track" bind:this={track} onscroll={onScroll}>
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
    <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => goToSlide(index - 1)}>
      <Icon name="left" size={16} />
    </button>
    <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => goToSlide(index + 1)}>
      <Icon name="right" size={16} />
    </button>
    <div class="carousel-dots" role="tablist" aria-label="Elegir foto">
      {#each images as _, i}
        <button
          type="button"
          class="carousel-dot"
          aria-label={`Foto ${i + 1} de ${total}`}
          aria-current={i === index ? 'true' : undefined}
          onclick={() => goToSlide(i)}
        ></button>
      {/each}
    </div>
  {/if}
</div>
