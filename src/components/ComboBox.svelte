<script lang="ts">
  /** «Completa tu compra»: el producto + sus acompañantes, con total y un solo botón para añadir todo a la bolsa. */
  import Icon from './Icon.svelte';
  import type { MoneyConfig, Product } from '../types.ts';
  import { addToCart, openPanel, pdpPick, showToast } from '../stores/index.ts';
  import { comboTotal } from '../lib/combo.ts';
  import { formatPrice } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';

  let { product, items, money, base, auto = false }: { product: Product; items: Product[]; money: MoneyConfig; base: string; auto?: boolean } = $props();

  let off = $state<Record<string, boolean>>({});
  const picked = $derived(items.filter((p) => !off[p.id]));
  const total = $derived(comboTotal([product, ...picked]));

  function toggle(id: string) { off = { ...off, [id]: !off[id] }; }

  function addAll() {
    const { selections, quantity } = $pdpPick;
    addToCart(product, selections, quantity);
    for (const p of picked) addToCart(p, {}, 1);
    showToast(`Añadiste ${picked.length + 1} productos a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }
</script>

<section class="combo" aria-labelledby="combo-title">
  <h2 id="combo-title" class="combo-title">{auto ? 'Te puede interesar' : 'Completa tu compra'}</h2>
  <ul class="combo-list">
    <li class="combo-item combo-main">
      <img src={product.image.src} alt="" width="56" height="56" loading="lazy" />
      <span class="combo-name">{product.name} <small>(este producto)</small></span>
      <span class="combo-price">{formatPrice(product.price, money)}</span>
    </li>
    {#each items as p (p.id)}
      <li class="combo-item">
        <label class="combo-check">
          <input type="checkbox" checked={!off[p.id]} onchange={() => toggle(p.id)} />
          <img src={p.image.src} alt="" width="56" height="56" loading="lazy" />
          <span class="combo-name"><a href={makeUrls(base).product(p.slug)}>{p.name}</a></span>
          <span class="combo-price">{formatPrice(p.price, money)}</span>
        </label>
      </li>
    {/each}
  </ul>
  <div class="combo-foot">
    <p class="combo-total">Total: <strong>{formatPrice(total, money)}</strong></p>
    <button type="button" class="btn" onclick={addAll}><Icon name="bag" size={18} /> Añadir {picked.length + 1} a la bolsa</button>
  </div>
</section>
