<script lang="ts">
  import Tip from './Tip.svelte';
  /** «Se vende bien con…»: elige a mano los productos que se ofrecen juntos en la ficha (ej. teléfono → funda). */
  import { products } from '../state.ts';
  import { MAX_RELATED } from '../../lib/combo.ts';
  import Icon from '../../components/Icon.svelte';

  let { related = $bindable([]), selfId = '' }: { related: string[]; selfId?: string } = $props();
  let q = $state('');

  const byId = $derived(new Map($products.map((p) => [p.id, p])));
  const chosen = $derived(related.map((id) => byId.get(id)).filter((p) => !!p));
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const results = $derived(
    q.trim()
      ? $products.filter((p) => p.id !== selfId && p.active && !related.includes(p.id) && norm(p.name).includes(norm(q))).slice(0, 6)
      : [],
  );
  const full = $derived(related.length >= MAX_RELATED);

  function add(id: string) {
    if (full || related.includes(id)) return;
    related = [...related, id];
    q = '';
  }
  const remove = (id: string) => { related = related.filter((x) => x !== id); };
</script>

<div class="rp">
  {#if chosen.length}
    <ul class="rp-chips" aria-label="Productos que acompañan a este">
      {#each chosen as p (p.id)}
        <li class="rp-chip">{p!.name}<button type="button" aria-label={`Quitar ${p!.name}`} onclick={() => remove(p!.id)}><Icon name="close" size={12} /></button></li>
      {/each}
    </ul>
  {/if}

  {#if !full}
    <label class="sr-only" for="rp-search">Buscar producto para combinar</label>
    <input id="rp-search" type="search" bind:value={q} placeholder="Buscar un producto (ej. funda)…" autocomplete="off"
      onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (results[0]) add(results[0].id); } }} />
    {#if results.length}
      <ul class="rp-results">
        {#each results as p (p.id)}
          <li><button type="button" onclick={() => add(p.id)}>+ {p.name}</button></li>
        {/each}
      </ul>
    {:else if q.trim()}
      <p class="hint">No hay productos activos con ese nombre.</p>
    {/if}
  {:else}
    <p class="hint">Máximo {MAX_RELATED} productos.</p>
  {/if}
  <p class="small muted">Opcional. <Tip text="Si no eliges ninguno, la tienda sugiere sola 2 productos de la misma categoría (los más vendidos con stock)." label="Ayuda: relacionados" /></p>
</div>
