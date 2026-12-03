<script lang="ts">
  /**
   * Vista previa de cómo se ve una página en Google y al compartirla en WhatsApp.
   * Es solo para mirar: los textos se cortan igual que lo hacen Google y WhatsApp.
   */
  import type { Img } from '../../types.ts';
  import { DESCRIPTION_MAX, TITLE_MAX, truncate } from '../../lib/seo.ts';

  let { title, description, image, host, siteName }: { title: string; description: string; image?: Img; host: string; siteName: string } = $props();

  const shownTitle = $derived(truncate(title, TITLE_MAX));
  const shownDesc = $derived(truncate(description, DESCRIPTION_MAX));
</script>

<div class="seo-prev">
  <figure class="prev" aria-label="Vista previa en Google">
    <figcaption>En Google</figcaption>
    <div class="g">
      <p class="g-site">{siteName} <span>{host}</span></p>
      <p class="g-title">{shownTitle || 'Sin título'}</p>
      <p class="g-desc">{shownDesc || 'Sin descripción'}</p>
    </div>
  </figure>

  <figure class="prev" aria-label="Vista previa al compartir por WhatsApp">
    <figcaption>Al compartir por WhatsApp</figcaption>
    <div class="w">
      {#if image?.src}
        <img class="w-img" src={image.src} alt="" width="1200" height="630" />
      {:else}
        <div class="w-img w-empty">Sin imagen: se usará la de la tienda</div>
      {/if}
      <div class="w-text">
        <b>{truncate(title, TITLE_MAX) || 'Sin título'}</b>
        <span>{truncate(description, 110)}</span>
        <small>{host}</small>
      </div>
    </div>
  </figure>
</div>
