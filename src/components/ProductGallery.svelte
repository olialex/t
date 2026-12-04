<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Img } from '../types.ts';

  /** Galería de la página de producto: foto grande + miniaturas. La primera foto se carga con prioridad (LCP). */
  let { images, name }: { images: Img[]; name: string } = $props();

  let slide = $state(0);
  const total = $derived(images.length);
  const go = (delta: number) => {
    if (total <= 1) return;
    slide = (((slide + delta) % total) + total) % total;
  };
</script>

<div class="pdp-gallery">
  <div class="pm-viewport pdp-viewport" role="group" aria-roledescription="carrusel" aria-label={`Fotos de ${name}`}>
    {#each images as photo, i (`${i}:${photo.src}`)}
      <img
        src={photo.src}
        alt={photo.alt || `${name}, foto ${i + 1}`}
        width="900"
        height="900"
        loading={i === 0 ? 'eager' : 'lazy'}
        fetchpriority={i === 0 ? 'high' : 'auto'}
        decoding="async"
        hidden={i !== slide}
      />
    {/each}
    {#if total > 1}
      <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => go(-1)}><Icon name="left" size={16} /></button>
      <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => go(1)}><Icon name="right" size={16} /></button>
    {/if}
  </div>
  {#if total > 1}
    <div class="thumbs" role="group" aria-label="Elegir foto">
      {#each images as photo, i (`${i}:${photo.src}`)}
        <button type="button" class="thumb" aria-label={`Ver foto ${i + 1} de ${total}`} aria-current={i === slide ? 'true' : undefined} onclick={() => (slide = i)}>
          <img src={photo.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
        </button>
      {/each}
    </div>
  {/if}
</div>
