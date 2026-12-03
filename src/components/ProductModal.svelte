<script lang="ts">
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import type { MoneyConfig, Selections } from '../types.ts';
  import { addToCart, closePanel, modalProduct, openPanel, showToast, panel } from '../stores/index.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';
  import { isOnSale } from '../lib/filters.ts';
  import { makeUrls } from '../lib/urls.ts';

  let { money, base }: { money: MoneyConfig; base: string } = $props();
  const urls = $derived(makeUrls(base));

  let slide = $state(0);
  let selections: Selections = $state({});

  const product = $derived($modalProduct);
  const gallery = $derived(product ? (product.gallery.length ? product.gallery : [product.image]) : []);
  const onSale = $derived(product ? isOnSale(product) : false);
  const secondary = $derived(product ? formatSecondary(product.price, money) : null);

  // Cada vez que se abre otro producto, reiniciamos galería y selección.
  $effect(() => {
    if ($panel === 'product' && product) {
      slide = 0;
      selections = {};
    }
  });

  function go(delta: number) {
    const total = gallery.length;
    slide = (((slide + delta) % total) + total) % total;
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

<Dialog id="product" variant="modal" label={product ? `Detalle de ${product.name}` : 'Detalle del producto'}>
  {#if product}
    <button type="button" class="icon-btn modal-close" aria-label="Cerrar detalle" onclick={closePanel}>
      <Icon name="close" />
    </button>

    <div class="pm">
      <div class="pm-media">
        <div class="pm-viewport" role="group" aria-roledescription="carrusel" aria-label={`Fotos de ${product.name}`}>
          {#each gallery as photo, i}
            <img
              src={photo.src}
              alt={photo.alt}
              width="800"
              height="800"
              decoding="async"
              hidden={i !== slide}
            />
          {/each}
          {#if gallery.length > 1}
            <button type="button" class="nav-btn nav-btn--prev" aria-label="Foto anterior" onclick={() => go(-1)}>
              <Icon name="left" size={16} />
            </button>
            <button type="button" class="nav-btn nav-btn--next" aria-label="Foto siguiente" onclick={() => go(1)}>
              <Icon name="right" size={16} />
            </button>
          {/if}
        </div>
        {#if gallery.length > 1}
          <div class="thumbs" role="group" aria-label="Elegir foto">
            {#each gallery as photo, i}
              <button
                type="button"
                class="thumb"
                aria-label={`Ver foto ${i + 1} de ${gallery.length}`}
                aria-current={i === slide ? 'true' : undefined}
                onclick={() => (slide = i)}
              >
                <img src={photo.src} alt="" width="64" height="64" loading="lazy" decoding="async" />
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="pm-info">
        {#if product.badge}<p class="kicker">{product.badge}</p>{/if}
        <h2 class="pm-title">{product.name}</h2>
        <p class="card-price pm-price">
          <span class="price-now">{formatPrice(product.price, money)}</span>
          {#if onSale && product.compareAtPrice}
            <s class="price-old"><span class="sr-only">Antes </span>{formatPrice(product.compareAtPrice, money)}</s>
          {/if}
          {#if secondary}<span class="price-alt">{secondary}</span>{/if}
        </p>
        {#if product.description}<p class="pm-desc">{product.description}</p>{:else if product.subtitle}<p class="pm-desc">{product.subtitle}</p>{/if}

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
                  style={value.hex ? `--swatch:${value.hex}` : undefined}
                  onclick={() => choose(option.name, value.label)}
                >
                  {#if !value.hex}{value.label}{/if}
                </button>
              {/each}
            </div>
          </fieldset>
        {/each}

        {#if product.specs?.length}
          <dl class="specs">
            {#each product.specs as spec}
              <div><dt>{spec.label}</dt><dd>{spec.value}</dd></div>
            {/each}
          </dl>
        {/if}

        <button type="button" class="btn btn--block pm-add" disabled={!product.inStock} onclick={add}>
          {product.inStock ? `Añadir a la bolsa · ${formatPrice(product.price, money)}` : 'Agotado'}
        </button>
        {#if (product.options?.length ?? 0) > 0}
          <p class="muted small">Las opciones son opcionales: las confirmamos contigo por WhatsApp.</p>
        {/if}
        <a class="link-arrow pm-more" href={urls.product(product.slug)}>Ver detalles completos <Icon name="arrow" size={16} /></a>
      </div>
    </div>
  {/if}
</Dialog>
