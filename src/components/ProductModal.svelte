<script lang="ts">
  import { inkFor } from '../lib/product-props.ts';
  import { onMount, tick } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { MoneyConfig, Selections } from '../types.ts';
  import { addToCart, closePanel, modalProduct, openPanel, showToast, panel } from '../stores/index.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';
  import { isOnSale } from '../lib/filters.ts';
  import { discountPercent, previewSummary, uniqueGallery } from '../lib/product-presentation.ts';
  import { clampSlideIndex, nearestSlideIndex } from '../lib/slider.ts';
  import { makeUrls } from '../lib/urls.ts';

  let { money, base }: { money: MoneyConfig; base: string } = $props();
  const urls = $derived(makeUrls(base));

  let slide = $state(0);
  let selections: Selections = $state({});
  let track: HTMLDivElement | undefined = $state();
  let lockedTarget: number | null = null;
  let lockTimer: number | undefined;

  const product = $derived($modalProduct);
  const gallery = $derived(product ? uniqueGallery(product.gallery, product.image) : []);
  const onSale = $derived(product ? isOnSale(product) : false);
  const discount = $derived(product ? discountPercent(product) : null);
  const secondary = $derived(product ? formatSecondary(product.price, money) : null);
  const summary = $derived(product ? previewSummary(product.description, product.subtitle, 140) : '');

  function slideOffsets(): number[] {
    if (!track) return [];
    return Array.from(track.querySelectorAll<HTMLElement>(':scope > .carousel-slide')).map((el) => el.offsetLeft);
  }

  // Cada vez que se abre otro producto, reiniciamos galería y selección.
  $effect(() => {
    if ($panel === 'product' && product) {
      slide = 0;
      selections = {};
      lockedTarget = null;
      window.clearTimeout(lockTimer);
      void tick().then(() => {
        if (track) track.scrollTo({ left: 0, behavior: 'auto' });
      });
    }
  });

  onMount(() => () => window.clearTimeout(lockTimer));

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
    const next = nearestSlideIndex(track.scrollLeft, offsets);
    if (next !== slide && next >= 0 && next < gallery.length) slide = next;
  }

  function onScrollEnd() {
    lockedTarget = null;
    window.clearTimeout(lockTimer);
    onScroll();
  }

  function goToSlide(index: number) {
    const total = gallery.length;
    if (total <= 1) return;
    const target = clampSlideIndex(index, total, true);
    slide = target;
    if (!track || track.clientWidth <= 0) return;
    const offsets = slideOffsets();
    const left = offsets[target] ?? target * track.clientWidth;
    lockedTarget = target;
    window.clearTimeout(lockTimer);
    lockTimer = window.setTimeout(() => {
      lockedTarget = null;
    }, 650);
    track.scrollTo({ left, behavior: 'smooth' });
  }

  function onViewportKeyDown(event: KeyboardEvent) {
    if (gallery.length <= 1) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goToSlide(slide + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goToSlide(slide - 1);
    }
  }

  function choose(name: string, value: string) {
    // Pulsar la opción ya elegida la desmarca (las opciones son opcionales).
    const next = { ...selections };
    if (next[name] === value) delete next[name];
    else next[name] = value;
    selections = next;
  }

  function add() {
    if (!product) return;
    addToCart(product, selections);
    closePanel();
    showToast(`«${product.name}» añadido a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }
</script>

<Dialog id="product" variant="modal" label={product ? `Vista rápida de ${product.name}` : 'Vista rápida'}>
  {#if product}
    <span class="pm-handle" aria-hidden="true"></span>
    <button type="button" class="icon-btn modal-close" aria-label="Cerrar vista rápida" onclick={closePanel}>
      <Icon name="close" />
    </button>

    <div class="pm">
      <div class="pm-media" class:has-thumbs={gallery.length > 1}>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="pm-viewport"
          use:revealArrows
          role="group"
          aria-roledescription="carrusel"
          aria-label={`Fotos de ${product.name}`}
          tabindex={gallery.length > 1 ? 0 : undefined}
          onkeydown={onViewportKeyDown}
        >
          {#if gallery.length > 0}
            <div class="carousel-track" bind:this={track} onscroll={onScroll} onscrollend={onScrollEnd}>
              {#each gallery as photo, i (`${i}:${photo.src}`)}
                <div class="carousel-slide">
                  <img
                    src={photo.src}
                    alt={photo.alt || `${product.name}, foto ${i + 1}`}
                    width="800"
                    height="800"
                    loading={i === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                  />
                </div>
              {/each}
            </div>
          {:else}
            <div class="pm-empty" aria-hidden="true">
              <Icon name="bag" size={40} />
            </div>
          {/if}

          {#if !product.inStock}
            <span class="chip chip--muted">Agotado</span>
          {:else if discount}
            <span class="chip chip--sale">-{discount}%</span>
          {:else if product.badge}
            <span class="chip">{product.badge}</span>
          {/if}

          {#if gallery.length > 1}
            <span class="carousel-counter" aria-hidden="true">{slide + 1} / {gallery.length}</span>
            <button
              type="button"
              class="nav-btn nav-btn--prev"
              aria-label="Foto anterior"
              onclick={() => goToSlide(slide - 1)}
            >
              <Icon name="left" size={16} />
            </button>
            <button
              type="button"
              class="nav-btn nav-btn--next"
              aria-label="Foto siguiente"
              onclick={() => goToSlide(slide + 1)}
            >
              <Icon name="right" size={16} />
            </button>
            <div class="carousel-dots" role="tablist" aria-label="Elegir foto">
              {#each gallery as _, i}
                <button
                  type="button"
                  class="carousel-dot"
                  aria-label={`Foto ${i + 1} de ${gallery.length}`}
                  aria-current={i === slide ? 'true' : undefined}
                  onclick={() => goToSlide(i)}
                ></button>
              {/each}
            </div>
          {/if}
        </div>

        {#if gallery.length > 1}
          <div class="thumbs pm-thumbs" role="group" aria-label="Miniaturas">
            {#each gallery as photo, i (`thumb:${i}:${photo.src}`)}
              <button
                type="button"
                class="thumb"
                aria-label={`Ver foto ${i + 1} de ${gallery.length}`}
                aria-current={i === slide ? 'true' : undefined}
                onclick={() => goToSlide(i)}
              >
                <img src={photo.thumb ?? photo.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="pm-side">
        <div class="pm-info">
          <div class="pm-head">
            {#if product.badge}
              <p class="kicker pm-kicker">{product.badge}</p>
            {/if}
            <h2 class="pm-title">{product.name}</h2>
            <p class="card-price pm-price">
              <span class="price-now">{formatPrice(product.price, money)}</span>
              {#if onSale && product.compareAtPrice}
                <s class="price-old"><span class="sr-only">Antes </span>{formatPrice(product.compareAtPrice, money)}</s>
              {/if}
              {#if secondary}<span class="price-alt">{secondary}</span>{/if}
            </p>
          </div>

          {#if summary}
            <p class="pm-summary">{summary}</p>
          {/if}

          {#if (product.options?.length ?? 0) > 0}
            <div class="pm-options">
              {#each product.options ?? [] as option (option.name)}
                <fieldset class="opt">
                  <legend>{option.name}{#if selections[option.name]}<span class="muted">: {selections[option.name]}</span>{/if}</legend>
                  <div class="opt-values">
                    {#each option.values as value (value.label)}
                      <button
                        type="button"
                        class="opt-btn"
                        class:is-swatch={!!value.hex}
                        aria-pressed={selections[option.name] === value.label}
                        aria-label={value.hex ? `${option.name} ${value.label}` : undefined}
                        title={value.label}
                        style={value.hex ? `--swatch:${value.hex};--ink:${inkFor(value.hex)}` : undefined}
                        onclick={() => choose(option.name, value.label)}
                      >
                        {#if !value.hex}{value.label}{:else if selections[option.name] === value.label}<Icon name="check" size={16} />{/if}
                      </button>
                    {/each}
                  </div>
                </fieldset>
              {/each}
            </div>
          {/if}
        </div>

        <div class="pm-foot">
          <button type="button" class="btn btn--block pm-add" disabled={!product.inStock} onclick={add}>
            {product.inStock ? `Añadir a la bolsa · ${formatPrice(product.price, money)}` : 'Agotado'}
          </button>
          <a class="pm-more-link" href={urls.product(product.slug)}>
            Ver ficha completa y especificaciones <Icon name="arrow" size={16} />
          </a>
        </div>
      </div>
    </div>
  {/if}
</Dialog>
