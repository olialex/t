<script lang="ts">
  import { inkFor } from '../lib/product-props.ts';
  import { onDestroy } from 'svelte';
  import Icon from './Icon.svelte';
  import type { MoneyConfig, Product, Selections } from '../types.ts';
  import { addToCart, openPanel, pdpPick, showToast } from '../stores/index.ts';
  import { formatPrice, formatSecondary } from '../lib/format.ts';

  /** Bloque de compra de la página de producto: opciones (opcionales), cantidad, botones y barra móvil fija. */
  let { product, money, consultUrl }: { product: Product; money: MoneyConfig; consultUrl: string } = $props();

  let selections: Selections = $state({});
  let quantity = $state(1);
  let justAdded = $state(false);
  let addedTimer: ReturnType<typeof setTimeout> | undefined;
  let actionsEl: HTMLDivElement | undefined = $state();
  let stickyVisible = $state(false);

  $effect(() => { pdpPick.set({ selections: { ...selections }, quantity }); });

  const unitTotal = $derived(product.price * quantity);
  const secondary = $derived(formatSecondary(unitTotal, money));

  onDestroy(() => {
    if (addedTimer) clearTimeout(addedTimer);
    if (typeof document !== 'undefined') {
      document.body.classList.remove('has-pdp-sticky');
    }
  });

  $effect(() => {
    const el = actionsEl;
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const mql = window.matchMedia('(max-width: 759px)');
    let outOfView = false;

    const syncSticky = () => {
      const active = mql.matches && outOfView;
      stickyVisible = active;
      document.body.classList.toggle('has-pdp-sticky', active);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        outOfView = !entry.isIntersecting;
        syncSticky();
      },
      { threshold: 0.1 },
    );

    observer.observe(el);
    mql.addEventListener('change', syncSticky);

    return () => {
      observer.disconnect();
      mql.removeEventListener('change', syncSticky);
      document.body.classList.remove('has-pdp-sticky');
    };
  });

  function choose(name: string, value: string) {
    // Pulsar la opción ya elegida la desmarca (las opciones son opcionales).
    const next = { ...selections };
    if (next[name] === value) delete next[name];
    else next[name] = value;
    selections = next;
  }

  function add() {
    if (!product.inStock) return;
    addToCart(product, selections, quantity);
    justAdded = true;
    if (addedTimer) clearTimeout(addedTimer);
    addedTimer = setTimeout(() => {
      justAdded = false;
    }, 1200);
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
            style={value.hex ? `--swatch:${value.hex};--ink:${inkFor(value.hex)}` : undefined}
            onclick={() => choose(option.name, value.label)}
          >
            {#if !value.hex}{value.label}{:else if selections[option.name] === value.label}<Icon name="check" size={16} />{/if}
          </button>
        {/each}
      </div>
    </fieldset>
  {/each}

  <div class="pdp-actions" bind:this={actionsEl}>
    <div class="stepper" role="group" aria-label="Cantidad">
      <button type="button" aria-label="Quitar uno" onclick={() => (quantity = Math.max(1, quantity - 1))} disabled={quantity <= 1}>
        <Icon name="minus" size={16} />
      </button>
      <span aria-live="polite">{quantity}</span>
      <button type="button" aria-label="Añadir uno" onclick={() => (quantity = Math.min(99, quantity + 1))}>
        <Icon name="plus" size={16} />
      </button>
    </div>
    <button type="button" class="btn pdp-add" class:is-added={justAdded} disabled={!product.inStock} onclick={add}>
      {#if !product.inStock}
        Agotado
      {:else if justAdded}
        <Icon name="check" size={18} /> Añadido a la bolsa
      {:else}
        <Icon name="bag" size={18} /> Añadir · {formatPrice(unitTotal, money)}
      {/if}
    </button>
  </div>

  <a class="btn btn--soft btn--block pdp-wa" href={consultUrl} target="_blank" rel="noopener">
    <Icon name="whatsapp" size={18} /> Consultar por WhatsApp
  </a>
</div>

<div class="pdp-sticky" hidden={!stickyVisible}>
  <div class="pdp-sticky-meta">
    <span class="pdp-sticky-price">{formatPrice(unitTotal, money)}</span>
    {#if secondary}
      <span class="pdp-sticky-alt">{secondary}</span>
    {:else}
      <span class="pdp-sticky-name">{product.name}</span>
    {/if}
  </div>
  <button type="button" class="btn pdp-sticky-btn" class:is-added={justAdded} disabled={!product.inStock} onclick={add}>
    {#if !product.inStock}
      Agotado
    {:else if justAdded}
      <Icon name="check" size={16} /> Añadido
    {:else}
      <Icon name="bag" size={16} /> Añadir
    {/if}
  </button>
</div>
