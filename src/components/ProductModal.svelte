<script lang="ts">
  import { inkFor } from '../lib/product-props.ts';
  import { onMount, tick } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import { revealArrows } from '../lib/reveal-arrows.ts';
  import type { MerchandisingConfig, MoneyConfig, Selections } from '../types.ts';
  import { addToCart, closePanel, modalProduct, openPanel, showToast, panel } from '../stores/index.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';
  import { isOnSale } from '../lib/filters.ts';
  import { discountPercent, previewSummary, resolveProductBadge, uniqueGallery } from '../lib/product-presentation.ts';
  import { createCarouselController } from '../lib/slider.ts';
  import { makeUrls } from '../lib/urls.ts';

  let {
    money,
    base,
    merchandising,
  }: { money: MoneyConfig; base: string; merchandising?: MerchandisingConfig } = $props();
  const urls = $derived(makeUrls(base));

  let slide = $state(0);
  let selections: Selections = $state({});
  let track: HTMLDivElement | undefined = $state();

  const product = $derived($modalProduct);
  const gallery = $derived(product ? uniqueGallery(product.gallery, product.image) : []);
  const onSale = $derived(product ? isOnSale(product) : false);
  const discount = $derived(product ? discountPercent(product) : null);
  const autoBadge = $derived(product ? resolveProductBadge(product, { merchandising }) : null);
  const secondary = $derived(product ? formatSecondary(product.price, money) : null);
  const summary = $derived(product ? previewSummary(product.description, product.subtitle, 140) : '');

  const carousel = createCarouselController({
    slideSelector: ':scope > .carousel-slide',
    wrap: true,
    getTotal: () => gallery.length,
    getIndex: () => slide,
    setIndex: (next) => {
      slide = next;
    },
  });

  $effect(() => carousel.attach(track));

  // Cada vez que se abre otro producto, reiniciamos galería y selección.
  $effect(() => {
    if ($panel === 'product' && product) {
      selections = {};
      void tick().then(() => carousel.reset());
    }
  });

  onMount(() => carousel.destroy);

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
          onkeydown={carousel.onKeyDown}
        >
          {#if gallery.length > 0}
            <div class="carousel-track" bind:this={track} onscroll={carousel.onScroll} onscrollend={carousel.onScrollEnd}>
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
          {/if}

          {#if gallery.length > 1}
            <span class="carousel-counter" aria-hidden="true">{slide + 1} / {gallery.length}</span>
            <button
              type="button"
              class="nav-btn nav-btn--prev"
              aria-label="Foto anterior"
              onclick={() => carousel.goTo(slide - 1)}
            >
              <Icon name="left" size={16} />
            </button>
            <button
              type="button"
              class="nav-btn nav-btn--next"
              aria-label="Foto siguiente"
              onclick={() => carousel.goTo(slide + 1)}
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
                  onclick={() => carousel.goTo(i)}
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
                onclick={() => carousel.goTo(i)}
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
            {#if autoBadge && autoBadge.kind !== 'out'}
              <p class="kicker pm-kicker">{autoBadge.label}</p>
            {/if}
            <h2 class="pm-title">{product.name}</h2>
            <p class="card-price pm-price">
              <span class="price-now">{formatPrice(product.price, money)}</span>
              {#if onSale && product.compareAtPrice}
                <s class="price-old"><span class="sr-only">Antes </span>{formatPrice(product.compareAtPrice, money)}</s>
              {/if}
              {#if discount}<span class="price-pct">-{discount}%</span>{/if}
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
