<script lang="ts">
  import type { MoneyConfig, Product } from '../types.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';
  import { isOnSale } from '../lib/filters.ts';
  import { addToCart, openProduct, showToast, openPanel } from '../stores/index.ts';
  import { makeUrls } from '../lib/urls.ts';
  import Icon from './Icon.svelte';

  let { product, money, base, eager = false }: { product: Product; money: MoneyConfig; base: string; eager?: boolean } =
    $props();

  const href = $derived(makeUrls(base).product(product.slug));

  const onSale = $derived(isOnSale(product));
  const secondary = $derived(formatSecondary(product.price, money));

  function quickAdd() {
    addToCart(product);
    showToast(`«${product.name}» añadido a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }
</script>

<article class="card" class:is-out={!product.inStock}>
  <!-- La foto abre la vista rápida (panel). El nombre es un enlace real a la página del producto (SEO). -->
  <button
    type="button"
    class="card-media"
    aria-haspopup="dialog"
    aria-label={`Vista rápida: ${product.name}`}
    onclick={() => openProduct(product)}
  >
    <img
      src={product.image.src}
      alt=""
      width="640"
      height="800"
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
    />
    {#if !product.inStock}
      <span class="chip chip--muted">Agotado</span>
    {:else if onSale}
      <span class="chip chip--sale">Oferta</span>
    {:else if product.badge}
      <span class="chip">{product.badge}</span>
    {/if}
  </button>

  <div class="card-body">
    <h3 class="card-title">
      <a class="card-title-btn" {href}>{product.name}</a>
    </h3>
    {#if product.subtitle}<p class="card-sub">{product.subtitle}</p>{/if}

    <div class="card-foot">
      <p class="card-price">
        <span class="price-now">{formatPrice(product.price, money)}</span>
        {#if onSale && product.compareAtPrice}
          <s class="price-old"><span class="sr-only">Antes </span>{formatPrice(product.compareAtPrice, money)}</s>
        {/if}
        {#if secondary}<span class="price-alt">{secondary}</span>{/if}
      </p>

      <!-- Siempre un solo botón: añadir. Elegir talla/color es opcional (en la vista rápida o en la página del producto). -->
      <button
        type="button"
        class="btn card-btn"
        disabled={!product.inStock}
        aria-label={product.inStock ? `Añadir ${product.name} a la bolsa` : `${product.name}: agotado`}
        onclick={quickAdd}
      >
        <Icon name="plus" size={18} />
        <span class="card-btn-label">{product.inStock ? 'Añadir' : 'Agotado'}</span>
      </button>
    </div>
  </div>
</article>
