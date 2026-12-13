<script lang="ts">
  import Tip from './Tip.svelte';
  import Icon from '../../components/Icon.svelte';
  import type { MerchandisingConfig, ShelfStrategy } from '../../types.ts';
  import type { AdminProduct } from '../types.ts';
  import { matchesWords, queryWords } from '../../lib/filters.ts';
  import { MERCHANDISING_STRATEGIES, normalizeMerchandising } from '../../lib/merchandising.ts';

  let {
    value,
    products,
    onchange,
  }: {
    value: MerchandisingConfig | undefined;
    products: readonly AdminProduct[];
    onchange: (next: MerchandisingConfig) => void;
  } = $props();

  const cfg = $derived(normalizeMerchandising(value));
  const selectedStrategy = $derived(
    MERCHANDISING_STRATEGIES.find((s) => s.id === cfg.defaultStrategy) ?? MERCHANDISING_STRATEGIES[0]!,
  );

  let query = $state('');
  let pickerLimit = $state(8);

  const byId = $derived(new Map(products.map((p) => [p.id, p])));
  const pinnedProducts = $derived(
    cfg.pinnedProductIds.map((id) => byId.get(id)).filter((p): p is AdminProduct => !!p),
  );
  const demotedProducts = $derived(
    cfg.demotedProductIds.map((id) => byId.get(id)).filter((p): p is AdminProduct => !!p),
  );

  const filteredCandidates = $derived.by(() => {
    const words = queryWords(query);
    return products.filter((p) => p.active && matchesWords(words, [p.name, p.sku]));
  });
  const visibleCandidates = $derived(filteredCandidates.slice(0, pickerLimit));

  function update(patch: Partial<MerchandisingConfig>) {
    onchange(normalizeMerchandising({ ...cfg, ...patch }));
  }

  function clampNum(raw: string, fallback: number, min: number, max: number): number {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  }

  function pinProduct(id: string) {
    if (cfg.pinnedProductIds.includes(id)) {
      update({ pinnedProductIds: cfg.pinnedProductIds.filter((x) => x !== id) });
      return;
    }
    update({
      pinnedProductIds: [...cfg.pinnedProductIds, id],
      demotedProductIds: cfg.demotedProductIds.filter((x) => x !== id),
    });
  }

  function demoteProduct(id: string) {
    if (cfg.demotedProductIds.includes(id)) {
      update({ demotedProductIds: cfg.demotedProductIds.filter((x) => x !== id) });
      return;
    }
    update({
      demotedProductIds: [...cfg.demotedProductIds, id],
      pinnedProductIds: cfg.pinnedProductIds.filter((x) => x !== id),
    });
  }

  function movePinned(id: string, dir: -1 | 1) {
    const idx = cfg.pinnedProductIds.indexOf(id);
    const to = idx + dir;
    if (idx === -1 || to < 0 || to >= cfg.pinnedProductIds.length) return;
    const next = [...cfg.pinnedProductIds];
    [next[idx], next[to]] = [next[to]!, next[idx]!];
    update({ pinnedProductIds: next });
  }

  function stockLabel(p: AdminProduct): string {
    if (p.stock === 0) return 'Agotado';
    if (typeof p.stock === 'number' && p.stock <= cfg.lowStockThreshold) return `Poco stock · ${p.stock} u.`;
    if (typeof p.stock === 'number') return `${p.stock} u.`;
    return 'Stock libre';
  }
</script>

<section id="merchandising" class="card settings-wide" aria-labelledby="h-merch">
  <div class="merch-head">
    <div>
      <h2 id="h-merch">Estantes, orden y etiquetas automáticas</h2>
      <p class="muted small">Estrategia general y etiquetas automáticas. <Tip text="Define cómo se ordena el catálogo y cuándo salen etiquetas como «Nuevo» u «Oferta», sin editar producto por producto." label="Ayuda: estantes" /></p>
    </div>
  </div>

  <div class="merch-grid">
    <div class="merch-block">
      <h3>Organización general del catálogo</h3>
      <div class="field" style="margin-top:8px">
        <label for="m-strategy">Estrategia por defecto («Recomendados»)</label>
        <select
          id="m-strategy"
          value={cfg.defaultStrategy}
          onchange={(e) => update({ defaultStrategy: e.currentTarget.value as ShelfStrategy })}
        >
          {#each MERCHANDISING_STRATEGIES as s (s.id)}
            <option value={s.id}>{s.label}</option>
          {/each}
        </select>
        <span class="hint">{selectedStrategy.description}</span>
      </div>

      <label class="switch">
        <input
          type="checkbox"
          checked={cfg.outOfStockToEnd}
          onchange={(e) => update({ outOfStockToEnd: e.currentTarget.checked })}
        />
        Enviar productos agotados al final del estante
      </label>

      <div class="field" style="margin-top:8px;margin-bottom:0">
        <label for="m-lowstock">Umbral de «poco stock» (unidades)</label>
        <input
          id="m-lowstock"
          type="number"
          min="1"
          max="200"
          value={cfg.lowStockThreshold}
          onchange={(e) => update({ lowStockThreshold: clampNum(e.currentTarget.value, cfg.lowStockThreshold, 1, 200) })}
        />
        <span class="hint">Se usa en colecciones configuradas como «Más vendidos con poco stock» y para dar un impulso ligero en el estante equilibrado.</span>
      </div>
    </div>

    <div class="merch-block">
      <h3>Etiquetas automáticas en tarjetas</h3>
      <p class="muted small" style="margin:4px 0 10px">Se calculan solas. <Tip text="Según la fecha, el descuento y las ventas confirmadas." label="Ayuda: etiquetas" /></p>

      <div class="merch-switches">
        <label class="switch">
          <input
            type="checkbox"
            checked={cfg.showNewBadge}
            onchange={(e) => update({ showNewBadge: e.currentTarget.checked })}
          />
          Mostrar etiqueta «Nuevo»
        </label>
        {#if cfg.showNewBadge}
          <div class="field merch-indent">
            <label for="m-newdays">Dejar de marcar como «Nuevo» después de (días)</label>
            <input
              id="m-newdays"
              type="number"
              min="1"
              max="365"
              value={cfg.newDays}
              onchange={(e) => update({ newDays: clampNum(e.currentTarget.value, cfg.newDays, 1, 365) })}
            />
            <span class="hint">La colección automática «Novedades» también usa este límite de {cfg.newDays} días.</span>
          </div>
        {/if}

        <label class="switch">
          <input
            type="checkbox"
            checked={cfg.showOfferBadge}
            onchange={(e) => update({ showOfferBadge: e.currentTarget.checked })}
          />
          Mostrar etiqueta «Oferta» en productos rebajados
        </label>

        <label class="switch">
          <input
            type="checkbox"
            checked={cfg.showBestSellerBadge}
            onchange={(e) => update({ showBestSellerBadge: e.currentTarget.checked })}
          />
          Mostrar etiqueta «Más vendido»
        </label>
        {#if cfg.showBestSellerBadge}
          <div class="field merch-indent" style="margin-bottom:0">
            <label for="m-bestseller-min">Unidades mínimas vendidas para destacarlo</label>
            <input
              id="m-bestseller-min"
              type="number"
              min="1"
              max="10000"
              value={cfg.bestSellerMinUnits}
              onchange={(e) => update({ bestSellerMinUnits: clampNum(e.currentTarget.value, cfg.bestSellerMinUnits, 1, 10000) })}
            />
          </div>
        {/if}
      </div>
    </div>
  </div>

  <div class="merch-placements">
    <div class="merch-placements-head">
      <div>
        <h3>Posición manual en el catálogo general</h3>
        <p class="muted small">Productos al frente o al final. <Tip text="Cada colección también tiene sus propias reglas en «Colecciones»." label="Ayuda: posición manual" /></p>
      </div>
    </div>

    {#if pinnedProducts.length > 0 || demotedProducts.length > 0}
      <div class="merch-assigned">
        {#if pinnedProducts.length > 0}
          <div class="merch-group">
            <p class="merch-group-title">Al frente ({pinnedProducts.length})</p>
            <ul class="list merch-compact-list">
              {#each pinnedProducts as p, i (p.id)}
                <li>
                  <span class="merch-item-meta">
                    <b>{p.name}</b>
                    <span class="small muted">{stockLabel(p)}</span>
                  </span>
                  <span class="row" style="gap:4px">
                    <button type="button" class="btn ghost sm icon" aria-label={`Subir ${p.name}`} disabled={i === 0} onclick={() => movePinned(p.id, -1)}>↑</button>
                    <button type="button" class="btn ghost sm icon" aria-label={`Bajar ${p.name}`} disabled={i === pinnedProducts.length - 1} onclick={() => movePinned(p.id, 1)}>↓</button>
                    <button type="button" class="btn ghost sm" onclick={() => pinProduct(p.id)}>Quitar</button>
                  </span>
                </li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if demotedProducts.length > 0}
          <div class="merch-group">
            <p class="merch-group-title">Al final ({demotedProducts.length})</p>
            <ul class="list merch-compact-list">
              {#each demotedProducts as p (p.id)}
                <li>
                  <span class="merch-item-meta">
                    <b>{p.name}</b>
                    <span class="small muted">{stockLabel(p)}</span>
                  </span>
                  <button type="button" class="btn ghost sm" onclick={() => demoteProduct(p.id)}>Quitar</button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}

    <div class="merch-picker">
      <div class="field" style="margin-bottom:8px">
        <label for="m-prod-q">Elegir productos para destacar o enviar al final</label>
        <input
          id="m-prod-q"
          type="search"
          bind:value={query}
          oninput={() => (pickerLimit = 8)}
          placeholder="Buscar producto por nombre o SKU…"
        />
      </div>

      <ul class="list merch-compact-list">
        {#each visibleCandidates as p (p.id)}
          {@const isPinned = cfg.pinnedProductIds.includes(p.id)}
          {@const isDemoted = cfg.demotedProductIds.includes(p.id)}
          <li>
            <span class="merch-item-meta">
              <span>{p.name}</span>
              <span class="small muted">{stockLabel(p)}</span>
            </span>
            <span class="row" style="gap:6px">
              <button
                type="button"
                class="btn ghost sm"
                aria-pressed={isPinned}
                onclick={() => pinProduct(p.id)}
              >
                {isPinned ? '✓ Al frente' : 'Al frente'}
              </button>
              <button
                type="button"
                class="btn ghost sm"
                aria-pressed={isDemoted}
                onclick={() => demoteProduct(p.id)}
              >
                {isDemoted ? '✓ Al final' : 'Al final'}
              </button>
            </span>
          </li>
        {:else}
          <li class="muted">No hay productos activos que coincidan.</li>
        {/each}
      </ul>

      {#if filteredCandidates.length > visibleCandidates.length}
        <div class="merch-more">
          <span class="small muted">Mostrando {visibleCandidates.length} de {filteredCandidates.length}</span>
          <button type="button" class="btn ghost sm" onclick={() => (pickerLimit += 12)}>Mostrar más</button>
        </div>
      {/if}
    </div>
  </div>
</section>

<style>
  .merch-head h2 { margin-bottom: 4px; }
  .merch-head p { margin: 0 0 12px; }
  .merch-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
    gap: 14px;
    padding-top: 10px;
    border-top: 1px solid var(--a-line);
  }
  .merch-block h3 { font-size: .95rem; margin: 0; }
  .merch-switches { display: grid; gap: 4px; }
  .merch-indent {
    margin: 4px 0 10px 34px;
    padding-left: 12px;
    border-left: 2px solid var(--a-line);
  }
  .merch-placements {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--a-line);
    display: grid;
    gap: 12px;
  }
  .merch-placements-head h3 { font-size: .95rem; margin: 0 0 4px; }
  .merch-placements-head p { margin: 0; }
  .merch-assigned {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
    gap: 12px;
  }
  .merch-group {
    padding: 10px 12px;
    border: 1px solid var(--a-line);
    border-radius: 8px;
    background: var(--a-bg);
  }
  .merch-group-title {
    margin: 0 0 6px;
    font-size: .82rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: .03em;
    color: var(--a-muted);
  }
  .merch-compact-list li { align-items: center; }
  .merch-item-meta { display: grid; gap: 2px; min-width: 0; }
  .merch-item-meta b,
  .merch-item-meta span { overflow-wrap: anywhere; }
  .merch-picker .btn[aria-pressed="true"] {
    background: var(--a-brand);
    border-color: var(--a-brand);
    color: var(--a-brand-ink);
  }
  .merch-more {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 8px;
  }
</style>
