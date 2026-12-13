<script lang="ts">
  import Tip from './Tip.svelte';
  /** Colecciones: crear, renombrar, elegir sus productos y definir la estrategia del estante. */
  import Icon from '../../components/Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { matchesWords, queryWords } from '../../lib/filters.ts';
  import { deepClone } from '../../lib/clone.ts';
  import {
    MERCHANDISING_STRATEGIES,
    isLowStockProduct,
    normalizeCollectionRule,
    normalizeMerchandising,
  } from '../../lib/merchandising.ts';
  import { collections, config, notify, products, repo, saveConfig } from '../state.ts';
  import type { Collection, CollectionMerchandisingRule, ShelfStrategy } from '../../types.ts';
  import type { AdminProduct } from '../types.ts';

  type OutOfStockChoice = 'inherit' | 'to-end' | 'keep';
  type PickerFilter = 'all' | 'selected' | 'unselected' | 'low-stock';

  interface EditingCollection {
    id?: string;
    title: string;
    productIds: string[];
    strategy: ShelfStrategy | 'inherit';
    outOfStock: OutOfStockChoice;
    pinnedProductIds: string[];
    demotedProductIds: string[];
  }

  let editing = $state<EditingCollection | null>(null);
  let deleteTarget = $state<Collection | null>(null);
  let q = $state('');
  let pickerFilter = $state<PickerFilter>('all');
  let pickerLimit = $state(12);
  let busy = $state(false);

  const globalMerch = $derived(normalizeMerchandising($config?.merchandising));
  const defaultStrategyMeta = $derived(
    MERCHANDISING_STRATEGIES.find((s) => s.id === globalMerch.defaultStrategy) ?? MERCHANDISING_STRATEGIES[0]!,
  );
  const effectiveStrategy = $derived(
    !editing || editing.strategy === 'inherit' ? globalMerch.defaultStrategy : editing.strategy,
  );
  const selectedStrategyMeta = $derived(
    MERCHANDISING_STRATEGIES.find((s) => s.id === effectiveStrategy) ?? defaultStrategyMeta,
  );

  const byId = $derived(new Map($products.map((p) => [p.id, p])));
  const nameOf = (id: string) => byId.get(id)?.name ?? '(producto borrado)';
  const thumb = (id: string) => { const i = byId.get(id)?.images[0]; return i ? i.thumb || i.src : ''; };

  function ruleFor(c: Collection): CollectionMerchandisingRule {
    const stored = globalMerch.collectionRules?.[c.id];
    return normalizeCollectionRule({ ...stored, ...c.merchandising });
  }

  function strategyLabel(strategy?: ShelfStrategy | 'inherit'): string {
    if (!strategy || strategy === 'inherit') return defaultStrategyMeta.label;
    return MERCHANDISING_STRATEGIES.find((s) => s.id === strategy)?.label ?? defaultStrategyMeta.label;
  }

  function start(c?: Collection) {
    q = '';
    pickerFilter = 'all';
    pickerLimit = 12;
    if (!c) {
      editing = {
        title: '',
        productIds: [],
        strategy: 'inherit',
        outOfStock: 'inherit',
        pinnedProductIds: [],
        demotedProductIds: [],
      };
      return;
    }
    const rule = ruleFor(c);
    const baseIds = [...c.productIds];
    const orderList = rule.orderedProductIds ?? [];
    const orderedIds =
      orderList.length > 0
        ? [
            ...orderList.filter((id) => baseIds.includes(id)),
            ...baseIds.filter((id) => !orderList.includes(id)),
          ]
        : baseIds;
    editing = {
      id: c.id,
      title: c.title,
      productIds: orderedIds,
      strategy: rule.strategy ?? 'inherit',
      outOfStock:
        rule.outOfStockToEnd === true ? 'to-end' : rule.outOfStockToEnd === false ? 'keep' : 'inherit',
      pinnedProductIds: [...(rule.pinnedProductIds ?? [])],
      demotedProductIds: [...(rule.demotedProductIds ?? [])],
    };
  }

  const selectedSet = $derived(new Set(editing?.productIds ?? []));

  const filteredCandidates = $derived.by(() => {
    const words = queryWords(q);
    return $products.filter((p) => {
      if (!matchesWords(words, [p.name, p.sku])) return false;
      if (pickerFilter === 'selected') return selectedSet.has(p.id);
      if (pickerFilter === 'unselected') return !selectedSet.has(p.id);
      if (pickerFilter === 'low-stock') {
        return isLowStockProduct({ inStock: p.active && (p.stock === null || p.stock > 0), stock: p.stock }, globalMerch.lowStockThreshold);
      }
      return true;
    });
  });

  const visibleCandidates = $derived(filteredCandidates.slice(0, pickerLimit));

  const selectedProducts = $derived.by(() => {
    if (!editing) return [];
    return editing.productIds
      .map((id) => byId.get(id))
      .filter((p): p is AdminProduct => !!p);
  });

  function toggleProduct(id: string) {
    if (!editing) return;
    if (editing.productIds.includes(id)) {
      editing.productIds = editing.productIds.filter((x) => x !== id);
      editing.pinnedProductIds = editing.pinnedProductIds.filter((x) => x !== id);
      editing.demotedProductIds = editing.demotedProductIds.filter((x) => x !== id);
    } else {
      editing.productIds = [...editing.productIds, id];
    }
  }

  function togglePin(id: string) {
    if (!editing) return;
    if (editing.pinnedProductIds.includes(id)) {
      editing.pinnedProductIds = editing.pinnedProductIds.filter((x) => x !== id);
      return;
    }
    editing.pinnedProductIds = [...editing.pinnedProductIds, id];
    editing.demotedProductIds = editing.demotedProductIds.filter((x) => x !== id);
  }

  function toggleDemote(id: string) {
    if (!editing) return;
    if (editing.demotedProductIds.includes(id)) {
      editing.demotedProductIds = editing.demotedProductIds.filter((x) => x !== id);
      return;
    }
    editing.demotedProductIds = [...editing.demotedProductIds, id];
    editing.pinnedProductIds = editing.pinnedProductIds.filter((x) => x !== id);
  }

  function moveProduct(id: string, dir: -1 | 1) {
    if (!editing) return;
    const idx = editing.productIds.indexOf(id);
    const to = idx + dir;
    if (idx === -1 || to < 0 || to >= editing.productIds.length) return;
    const next = [...editing.productIds];
    [next[idx], next[to]] = [next[to]!, next[idx]!];
    editing.productIds = next;
  }

  function stockBadge(p: AdminProduct): { label: string; kind: 'bad' | 'warn' | 'ok' } {
    if (!p.active || p.stock === 0) return { label: !p.active ? 'Oculto' : 'Agotado', kind: 'bad' };
    if (typeof p.stock === 'number' && p.stock <= globalMerch.lowStockThreshold) {
      return { label: `Poco stock · ${p.stock} u.`, kind: 'warn' };
    }
    if (typeof p.stock === 'number') return { label: `${p.stock} u.`, kind: 'ok' };
    return { label: 'Stock libre', kind: 'ok' };
  }

  async function save() {
    if (!editing || busy) return;
    busy = true;
    try {
      const validIds = editing.productIds.filter((id) => byId.has(id));
      const validSet = new Set(validIds);
      const saved = await $repo!.saveCollection({
        id: editing.id,
        title: editing.title,
        productIds: validIds,
      });

      const nextRuleRaw: CollectionMerchandisingRule = {};
      if (editing.strategy !== 'inherit') nextRuleRaw.strategy = editing.strategy;
      if (editing.outOfStock === 'to-end') nextRuleRaw.outOfStockToEnd = true;
      else if (editing.outOfStock === 'keep') nextRuleRaw.outOfStockToEnd = false;
      const pinned = editing.pinnedProductIds.filter((id) => validSet.has(id));
      const demoted = editing.demotedProductIds.filter((id) => validSet.has(id) && !pinned.includes(id));
      if (pinned.length > 0) nextRuleRaw.pinnedProductIds = pinned;
      if (demoted.length > 0) nextRuleRaw.demotedProductIds = demoted;
      if (effectiveStrategy === 'manual' && validIds.length > 0) {
        nextRuleRaw.orderedProductIds = validIds;
      }

      const cleanRule = normalizeCollectionRule(nextRuleRaw);
      const savedWithRule: Collection =
        Object.keys(cleanRule).length > 0
          ? { ...saved, merchandising: cleanRule }
          : { id: saved.id, slug: saved.slug, title: saved.title, productIds: saved.productIds };

      collections.update((l) =>
        l.some((c) => c.id === saved.id)
          ? l.map((c) => (c.id === saved.id ? savedWithRule : c))
          : [...l, savedWithRule],
      );

      if ($config) {
        const nextCfg = deepClone($config);
        const rules = { ...(nextCfg.merchandising?.collectionRules ?? {}) };
        if (Object.keys(cleanRule).length > 0) rules[saved.id] = cleanRule;
        else delete rules[saved.id];
        nextCfg.merchandising = normalizeMerchandising({
          ...(nextCfg.merchandising ?? {}),
          collectionRules: rules,
        });
        await saveConfig(nextCfg);
      }

      notify('Colección guardada.');
      editing = null;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo guardar.', 'error');
    } finally {
      busy = false;
    }
  }

  async function confirmRemove() {
    const c = deleteTarget;
    if (!c) return;
    try {
      await $repo!.deleteCollection(c.id);
      collections.update((l) => l.filter((x) => x.id !== c.id));
      if ($config?.merchandising?.collectionRules?.[c.id]) {
        const nextCfg = deepClone($config);
        const rules = { ...(nextCfg.merchandising?.collectionRules ?? {}) };
        delete rules[c.id];
        nextCfg.merchandising = normalizeMerchandising({
          ...(nextCfg.merchandising ?? {}),
          collectionRules: rules,
        });
        await saveConfig(nextCfg);
      }
      notify('Colección borrada.');
      deleteTarget = null;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo borrar.', 'error');
    }
  }
</script>

<section aria-labelledby="col-h">
  {#if editing}
    <div class="col-editor">
      <div class="card">
        <div class="topbar" style="margin-bottom:10px">
          <h2 id="col-h">{editing.id ? `Editando: ${editing.title || 'Colección'}` : 'Nueva colección'}</h2>
          <span class="spacer"></span>
          <button type="button" class="btn ghost sm" onclick={() => (editing = null)}>Volver</button>
        </div>
        <div class="field">
          <label for="col-t">Nombre de la colección</label>
          <input id="col-t" type="text" bind:value={editing.title} placeholder="Día de la Madre" />
        </div>

        <div class="cols2">
          <div class="field">
            <label for="col-strat">Estrategia de orden en el estante</label>
            <select id="col-strat" bind:value={editing.strategy}>
              <option value="inherit">Usar estrategia general ({defaultStrategyMeta.label})</option>
              {#each MERCHANDISING_STRATEGIES as s (s.id)}
                <option value={s.id}>{s.label}</option>
              {/each}
            </select>
            <span class="hint">{selectedStrategyMeta.description}</span>
          </div>

          <div class="field">
            <label for="col-oos">Productos agotados</label>
            <select id="col-oos" bind:value={editing.outOfStock}>
              <option value="inherit">
                Heredar ajuste general ({globalMerch.outOfStockToEnd ? 'enviar al final' : 'respetar posición'})
              </option>
              <option value="to-end">Enviar agotados al final</option>
              <option value="keep">Respetar su orden elegido</option>
            </select>
          </div>
        </div>

        {#if selectedProducts.length > 0}
          <div class="col-shelf-box">
            <div class="col-shelf-head">
              <div>
                <h3>Organizar productos en esta colección ({selectedProducts.length})</h3>
                <p class="muted small">«Al frente» o «Al final» <Tip text="Marca los destacados para enviarlos al frente y los secundarios al final. Con orden manual también puedes usar las flechas." label="Ayuda: organizar productos" /></p>
              </div>
            </div>

            <ul class="list col-shelf-list">
              {#each selectedProducts as p, idx (p.id)}
                {@const badge = stockBadge(p)}
                {@const pinned = editing.pinnedProductIds.includes(p.id)}
                {@const demoted = editing.demotedProductIds.includes(p.id)}
                <li>
                  <div class="col-item-main">
                    <b>{p.name}</b>
                    <span class={`chip ${badge.kind}`}>{badge.label}</span>
                  </div>
                  <div class="col-item-acts">
                    {#if effectiveStrategy === 'manual'}
                      <button type="button" class="btn ghost sm icon" aria-label={`Subir ${p.name}`} disabled={idx === 0} onclick={() => moveProduct(p.id, -1)}>↑</button>
                      <button type="button" class="btn ghost sm icon" aria-label={`Bajar ${p.name}`} disabled={idx === selectedProducts.length - 1} onclick={() => moveProduct(p.id, 1)}>↓</button>
                    {/if}
                    <button type="button" class="btn ghost sm" aria-pressed={pinned} onclick={() => togglePin(p.id)}>
                      {pinned ? '✓ Al frente' : 'Al frente'}
                    </button>
                    <button type="button" class="btn ghost sm" aria-pressed={demoted} onclick={() => toggleDemote(p.id)}>
                      {demoted ? '✓ Al final' : 'Al final'}
                    </button>
                    <button type="button" class="btn ghost sm" aria-label={`Quitar ${p.name}`} onclick={() => toggleProduct(p.id)}>Quitar</button>
                  </div>
                </li>
              {/each}
            </ul>
          </div>
        {/if}

        <div class="col-picker-box">
          <div class="field" style="margin-bottom:8px">
            <label for="col-q">Elegir productos de la tienda <span class="muted">({editing.productIds.length} seleccionados)</span></label>
            <input
              id="col-q"
              type="search"
              bind:value={q}
              oninput={() => (pickerLimit = 12)}
              placeholder="Buscar producto por nombre o SKU…"
            />
          </div>

          <div class="pill-tabs" role="group" aria-label="Filtrar productos disponibles" style="margin-bottom:8px">
            <button type="button" class="pill" aria-pressed={pickerFilter === 'all'} onclick={() => { pickerFilter = 'all'; pickerLimit = 12; }}>Todos</button>
            <button type="button" class="pill" aria-pressed={pickerFilter === 'selected'} onclick={() => { pickerFilter = 'selected'; pickerLimit = 12; }}>Elegidos · {editing.productIds.length}</button>
            <button type="button" class="pill" aria-pressed={pickerFilter === 'unselected'} onclick={() => { pickerFilter = 'unselected'; pickerLimit = 12; }}>Sin elegir</button>
            <button type="button" class="pill" aria-pressed={pickerFilter === 'low-stock'} onclick={() => { pickerFilter = 'low-stock'; pickerLimit = 12; }}>Poco stock</button>
          </div>

          <ul class="list col-picker-list">
            {#each visibleCandidates as p (p.id)}
              {@const badge = stockBadge(p)}
              <li>
                <label class="switch col-pick-label">
                  <input type="checkbox" checked={editing.productIds.includes(p.id)} onchange={() => toggleProduct(p.id)} />
                  <span>{p.name}</span>
                </label>
                <span class={`chip ${badge.kind}`}>{badge.label}</span>
              </li>
            {:else}
              <li class="muted">No hay productos que coincidan.</li>
            {/each}
          </ul>

          {#if filteredCandidates.length > visibleCandidates.length}
            <div class="col-more-row">
              <span class="small muted">Mostrando {visibleCandidates.length} de {filteredCandidates.length}</span>
              <button type="button" class="btn ghost sm" onclick={() => (pickerLimit += 16)}>Mostrar más</button>
            </div>
          {/if}
        </div>

        {#if editing.productIds.some((id) => !byId.has(id))}
          <p class="small muted">Había productos borrados en esta colección: se quitarán al guardar.</p>
        {/if}

        <div class="row" style="gap:8px;margin-top:14px">
          <button type="button" class="btn" disabled={busy} onclick={save}>{busy ? 'Guardando…' : 'Guardar colección'}</button>
          <button type="button" class="btn ghost" disabled={busy} onclick={() => (editing = null)}>Cancelar</button>
        </div>
      </div>
    </div>
  {:else}
    <div class="topbar">
      <h2 id="col-h" class="sr-only">Listado de colecciones</h2>
      <p class="small muted" style="margin:0;flex:1 1 260px">Agrupa productos por tema o temporada. <Tip text="Para mostrarlas en el inicio, usa la sección «Colecciones» en Apariencia." label="Ayuda: colecciones" /></p>
      <a class="btn ghost sm" href="#/ajustes/merchandising">
        <Icon name="sliders" size={16} />Ajustes generales del estante
      </a>
      <button type="button" class="btn" onclick={() => start()}>
        <Icon name="plus" size={16} />Nueva colección
      </button>
    </div>
    <ul class="col-grid">
      {#each $collections as c (c.id)}
        {@const rule = ruleFor(c)}
        {@const shown = c.productIds.filter((id) => thumb(id)).slice(0, 4)}
        <li class="card col-card">
          <div class="col-collage" class:one={shown.length === 1} aria-hidden="true">
            {#each shown as id (id)}<img src={thumb(id)} alt="" loading="lazy" />{:else}<span class="col-empty"><Icon name="tag" size={28} /></span>{/each}
          </div>
          <div class="col-row-info">
            <h2 class="col-name">{c.title}</h2>
            <div class="row" style="gap:6px;flex-wrap:wrap">
              <span class="chip">{c.productIds.length} {c.productIds.length === 1 ? 'producto' : 'productos'}</span>
              <span class="chip">{rule.strategy ? strategyLabel(rule.strategy) : `General: ${defaultStrategyMeta.label}`}</span>
              {#if (rule.pinnedProductIds?.length ?? 0) > 0}
                <span class="chip accent">{rule.pinnedProductIds?.length} al frente</span>
              {/if}
            </div>
          </div>
          <div class="col-acts">
            <button type="button" class="btn ghost sm" onclick={() => start(c)}><Icon name="pencil" size={16} />Editar</button>
            <button type="button" class="btn ghost sm" aria-label={`Borrar ${c.title}`} onclick={() => (deleteTarget = c)}><Icon name="trash" size={16} /></button>
          </div>
        </li>
      {:else}
        <li class="card muted" style="padding:24px;text-align:center;grid-column:1/-1">Todavía no tienes colecciones.</li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Borrar colección"
  message={deleteTarget ? `¿Borrar la colección «${deleteTarget.title}»? Los productos no se borran.` : ''}
  confirmLabel="Borrar"
  danger
  onconfirm={confirmRemove}
  oncancel={() => (deleteTarget = null)}
/>

<style>
  .col-row-info { display: grid; gap: 3px; min-width: 0; }
  .col-shelf-box,
  .col-picker-box {
    margin-top: 14px;
    padding-top: 14px;
    border-top: 1px solid var(--a-line);
  }
  .col-shelf-head h3 { font-size: .95rem; margin: 0 0 4px; }
  .col-shelf-head p { margin: 0 0 8px; }
  .col-shelf-list li,
  .col-picker-list li {
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .col-item-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1 1 220px; }
  .col-item-acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .col-item-acts .btn[aria-pressed="true"] {
    background: var(--a-brand);
    border-color: var(--a-brand);
    color: var(--a-brand-ink);
  }
  .col-pick-label { flex: 1 1 220px; min-width: 0; }
  .col-more-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
  }
</style>
