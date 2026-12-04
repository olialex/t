<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Img } from '../types.ts';

  let { images }: { images: Img[] } = $props();
  let index = $state(0);

  function go(delta: number) {
    const total = images.length;
    if (total <= 1) return;
    index = (((index + delta) % total) + total) % total;
  }
</script>

<div class="about-carousel" role="group" aria-roledescription="carrusel" aria-label="Galería de fotos">
  {#each images as image, i}
    <img
      src={image.src}
      alt={image.alt}
      width="800"
      height="800"
      loading="lazy"
      decoding="async"
      hidden={i !== index}
    />
  {/each}

  {#if images.length > 1}
    <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => go(-1)}>
      <Icon name="left" size={16} />
    </button>
    <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => go(1)}>
      <Icon name="right" size={16} />
    </button>
    <div class="dots" role="group" aria-label="Elegir foto">
      {#each images as _, i}
        <button type="button" class="dot" aria-label={`Foto ${i + 1} de ${images.length}`} aria-current={i === index ? 'true' : undefined} onclick={() => (index = i)}></button>
      {/each}
    </div>
  {/if}
</div>
