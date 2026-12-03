<script lang="ts">
  import ProductCard from './ProductCard.svelte';
  import type { MoneyConfig, Product } from '../types.ts';

  // Cuadrícula simple (sin filtros) para las páginas de colección.
  let { products, money, base }: { products: Product[]; money: MoneyConfig; base: string } = $props();
</script>

<div class="grid">
  {#each products as product, i (product.id)}
    <ProductCard {product} {money} {base} eager={i < 4} />
  {/each}
</div>
