<script lang="ts">
  import Icon from './Icon.svelte';
  import type { MoneyConfig, Product, Selections } from '../types.ts';
  import { addToCart, openPanel, showToast } from '../stores/index.ts';
  import { formatPrice } from '../lib/format.ts';

  /** Bloque de compra de la página de producto: opciones (opcionales), cantidad y botones. */
  let { product, money, consultUrl }: { product: Product; money: MoneyConfig; consultUrl: string } = $props();

  let selections: Selections = $state({});
  let quantity = $state(1);

  function choose(name: string, value: string) {
    // Pulsar la opción ya elegida la desmarca (las opciones son opcionales).
    const next = { ...selections };
    if (next[name] === value) delete next[name];
    else next[name] = value;
    selections = next;
  }

  function add() {
    addToCart(product, selections, quantity);
    showToast(`«${product.name}» añadido a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }
</script>

<div class="pdp-buy">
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
  {#if (product.options?.length ?? 0) > 0}
    <p class="muted small">Las opciones son opcionales: si no eliges, las confirmamos contigo por WhatsApp.</p>
  {/if}

  <div class="pdp-actions">
    <div class="stepper" role="group" aria-label="Cantidad">
      <button type="button" aria-label="Quitar uno" onclick={() => (quantity = Math.max(1, quantity - 1))} disabled={quantity <= 1}><Icon name="minus" size={16} /></button>
      <span aria-live="polite">{quantity}</span>
      <button type="button" aria-label="Añadir uno" onclick={() => (quantity = Math.min(99, quantity + 1))}><Icon name="plus" size={16} /></button>
    </div>
    <button type="button" class="btn pdp-add" disabled={!product.inStock} onclick={add}>
      {product.inStock ? `Añadir a la bolsa · ${formatPrice(product.price * quantity, money)}` : 'Agotado'}
    </button>
  </div>

  <a class="btn btn--soft btn--block" href={consultUrl} target="_blank" rel="noopener">
    <Icon name="chat" size={18} /> Consultar por WhatsApp
  </a>
</div>
