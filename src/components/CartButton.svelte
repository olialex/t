<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { cartCount, loadCart, openPanel, panel } from '../stores/index.ts';

  let { storeSlug }: { storeSlug: string } = $props();

  // Este botón es la primera isla en cargar el carrito guardado.
  onMount(() => loadCart(storeSlug));
</script>

<button
  type="button"
  class="cart-btn"
  aria-haspopup="dialog"
  aria-expanded={$panel === 'cart'}
  onclick={() => openPanel('cart')}
>
  <Icon name="bag" size={18} />
  <span>Bolsa</span>
  <span class="count" aria-label={`${$cartCount} productos`}>{$cartCount}</span>
</button>
