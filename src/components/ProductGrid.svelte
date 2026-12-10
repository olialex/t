<script lang="ts">
  import ProductCard from './ProductCard.svelte';
  import type { MerchandisingConfig, MoneyConfig, Product } from '../types.ts';

  // Cuadrícula simple (sin filtros) para las páginas de colección.
  let {
    products,
    money,
    base,
    merchandising,
  }: { products: Product[]; money: MoneyConfig; base: string; merchandising?: MerchandisingConfig } = $props();
</script>

<div class="grid">
  {#each products as product, i (product.id)}
    <ProductCard {product} {money} {base} {merchandising} eager={i < 4} />
  {/each}
</div>
