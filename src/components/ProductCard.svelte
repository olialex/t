<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { MerchandisingConfig, MoneyConfig, Product } from '../types.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';
  import { isOnSale } from '../lib/filters.ts';
  import { discountPercent, resolveProductBadge, uniqueGallery } from '../lib/product-presentation.ts';
  import { addToCart, openProduct, showToast, openPanel } from '../stores/index.ts';
  import { makeUrls } from '../lib/urls.ts';
  import Icon from './Icon.svelte';

  let {
    product,
    money,
    base,
    eager = false,
    merchandising,
  }: {
    product: Product;
    money: MoneyConfig;
    base: string;
    eager?: boolean;
    merchandising?: MerchandisingConfig;
  } = $props();

  const href = $derived(makeUrls(base).product(product.slug));
  const primary = $derived(product.image?.src ? product.image : uniqueGallery(product.gallery)[0]);
  const onSale = $derived(isOnSale(product));
  const discount = $derived(discountPercent(product));
  const autoBadge = $derived(resolveProductBadge(product, { merchandising }));
  const secondary = $derived(formatSecondary(product.price, money));

  let justAdded = $state(false);
  let addedTimer: ReturnType<typeof setTimeout> | undefined;

  onDestroy(() => {
    if (addedTimer) clearTimeout(addedTimer);
  });

  function quickAdd() {
    addToCart(product);
    justAdded = true;
    if (addedTimer) clearTimeout(addedTimer);
    addedTimer = setTimeout(() => {
      justAdded = false;
    }, 1200);
    showToast(`«${product.name}» añadido a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }
</script>

<article class="card" class:is-out={!product.inStock}>
  <!-- La foto abre la vista rápida (drawer/modal con slider). El título enlaza a la página del producto. -->
  <button
    type="button"
    class="card-media"
    aria-haspopup="dialog"
    aria-label={`Vista rápida: ${product.name}`}
    onclick={() => openProduct(product)}
  >
    {#if primary}
      <img
        src={primary.thumb ?? primary.src}
        alt=""
        width="640"
        height="800"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
      />
    {:else}
      <span class="card-empty" aria-hidden="true">
        <Icon name="bag" size={28} />
      </span>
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
  </button>

  <div class="card-body">
    <h3 class="card-title">
      <a class="card-title-btn" {href}>{product.name}</a>
    </h3>

    <div class="card-foot">
      <p class="card-price">
        <span class="price-now">{formatPrice(product.price, money)}</span>
        {#if onSale && product.compareAtPrice}
          <s class="price-old"><span class="sr-only">Antes </span>{formatPrice(product.compareAtPrice, money)}</s>
        {/if}
        {#if discount}<span class="price-pct">-{discount}%</span>{/if}
        {#if secondary}<span class="price-alt">{secondary}</span>{/if}
      </p>

      <button
        type="button"
        class="btn card-btn"
        class:is-added={justAdded}
        disabled={!product.inStock}
        aria-label={product.inStock ? `Añadir ${product.name} a la bolsa` : `${product.name}: agotado`}
        onclick={quickAdd}
      >
        <Icon name={justAdded ? 'check' : 'plus'} size={17} />
        <span class="card-btn-label">{!product.inStock ? 'Agotado' : justAdded ? 'Añadido' : 'Añadir'}</span>
      </button>
    </div>
  </div>
</article>
