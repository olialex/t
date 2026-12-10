<script lang="ts">
  import type { MoneyConfig, Product } from '../types.ts';
  import { buildPriceHistogram, normalizePriceRange } from '../lib/filters.ts';
  import { formatPrice, plural } from '../lib/format.ts';

  let {
    products,
    money,
    minPrice,
    maxPrice,
    scopeLabel = 'la tienda',
    onChange,
  }: {
    products: Product[];
    money: MoneyConfig;
    minPrice: number | null;
    maxPrice: number | null;
    scopeLabel?: string;
    onChange: (next: { minPrice: number | null; maxPrice: number | null }) => void;
  } = $props();

  const hist = $derived(buildPriceHistogram(products, minPrice, maxPrice, 18));
  const bounds = $derived({ min: hist.min, max: hist.max });
  const span = $derived(Math.max(0, bounds.max - bounds.min));
  const step = $derived(span > 0 && span <= 5 ? 0.5 : 1);
  const canSlide = $derived(span > 0 && products.length > 0);

  const startPct = $derived(span > 0 ? ((hist.effectiveMin - bounds.min) / span) * 100 : 0);
  const endPct = $derived(span > 0 ? ((hist.effectiveMax - bounds.min) / span) * 100 : 100);

  let activeThumb: 'min' | 'max' | null = $state(null);
  let minDraft = $state('');
  let maxDraft = $state('');
  let minFocused = $state(false);
  let maxFocused = $state(false);

  $effect(() => {
    if (!minFocused) minDraft = minPrice === null ? '' : String(minPrice);
  });
  $effect(() => {
    if (!maxFocused) maxDraft = maxPrice === null ? '' : String(maxPrice);
  });

  const minTopPriority = $derived(activeThumb === 'min' || (activeThumb !== 'max' && startPct > 85));

  function parseDraft(raw: string): number | null {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function onMinRangeInput(e: Event) {
    const raw = Number((e.currentTarget as HTMLInputElement).value);
    const clamped = Math.min(raw, hist.effectiveMax);
    onChange(normalizePriceRange(clamped, maxPrice, bounds));
  }

  function onMaxRangeInput(e: Event) {
    const raw = Number((e.currentTarget as HTMLInputElement).value);
    const clamped = Math.max(raw, hist.effectiveMin);
    onChange(normalizePriceRange(minPrice, clamped, bounds));
  }

  function onMinTextInput(e: Event) {
    const val = (e.currentTarget as HTMLInputElement).value;
    minDraft = val;
    if (val.trim() === '') {
      onChange({ minPrice: null, maxPrice });
      return;
    }
    const n = parseDraft(val);
    if (n !== null && n >= bounds.min && n <= hist.effectiveMax) {
      onChange(normalizePriceRange(n, maxPrice, bounds));
    }
  }

  function onMaxTextInput(e: Event) {
    const val = (e.currentTarget as HTMLInputElement).value;
    maxDraft = val;
    if (val.trim() === '') {
      onChange({ minPrice, maxPrice: null });
      return;
    }
    const n = parseDraft(val);
    if (n !== null && n <= bounds.max && n >= hist.effectiveMin) {
      onChange(normalizePriceRange(minPrice, n, bounds));
    }
  }

  function commitMinText() {
    minFocused = false;
    const parsed = parseDraft(minDraft);
    const next = normalizePriceRange(parsed, maxPrice, bounds);
    minDraft = next.minPrice === null ? '' : String(next.minPrice);
    onChange(next);
  }

  function commitMaxText() {
    maxFocused = false;
    const parsed = parseDraft(maxDraft);
    const next = normalizePriceRange(minPrice, parsed, bounds);
    maxDraft = next.maxPrice === null ? '' : String(next.maxPrice);
    onChange(next);
  }

  const isFiltered = $derived(minPrice !== null || maxPrice !== null);
</script>

<fieldset class="f-section price-filter">
  <div class="price-filter-head">
    <legend>Precio ({money.symbol})</legend>
    {#if products.length > 0}
      <span class="price-filter-summary">
        {#if span > 0}
          {formatPrice(hist.effectiveMin, money)} – {formatPrice(hist.effectiveMax, money)}
        {:else}
          {formatPrice(bounds.min, money)}
        {/if}
      </span>
    {/if}
  </div>

  {#if products.length > 0}
    <p class="price-filter-note">
      {#if isFiltered}
        {hist.inRangeCount} de {plural(hist.totalCount, 'producto', 'productos')} en este rango ({scopeLabel})
      {:else}
        Distribución en {scopeLabel} ({plural(hist.totalCount, 'producto', 'productos')})
      {/if}
    </p>

    <div class="price-visual">
      <div class="price-hist" aria-hidden="true">
        {#each hist.bins as bin, idx (idx)}
          <span
            class="price-hist-bar"
            class:is-in={bin.inRange}
            class:is-empty={bin.count === 0}
            style:height={`${bin.heightPct}%`}
            title={`${formatPrice(bin.from, money)} – ${formatPrice(bin.to, money)}: ${plural(bin.count, 'producto', 'productos')}`}
          ></span>
        {/each}
      </div>

      {#if canSlide}
        <div
          class="price-slider"
          style:--start={`${startPct}%`}
          style:--end={`${endPct}%`}
        >
          <div class="price-track" aria-hidden="true">
            <div class="price-track-fill"></div>
          </div>
          <input
            type="range"
            class="price-thumb price-thumb--min"
            class:is-priority={minTopPriority}
            min={bounds.min}
            max={bounds.max}
            {step}
            value={hist.effectiveMin}
            aria-label="Precio mínimo"
            onpointerdown={() => (activeThumb = 'min')}
            onpointerup={() => (activeThumb = null)}
            onfocus={() => (activeThumb = 'min')}
            onblur={() => (activeThumb = null)}
            oninput={onMinRangeInput}
          />
          <input
            type="range"
            class="price-thumb price-thumb--max"
            class:is-priority={!minTopPriority}
            min={bounds.min}
            max={bounds.max}
            {step}
            value={hist.effectiveMax}
            aria-label="Precio máximo"
            onpointerdown={() => (activeThumb = 'max')}
            onpointerup={() => (activeThumb = null)}
            onfocus={() => (activeThumb = 'max')}
            onblur={() => (activeThumb = null)}
            oninput={onMaxRangeInput}
          />
        </div>
      {/if}
    </div>
  {/if}

  <div class="price-pair">
    <div class="field">
      <label for="f-min">Mínimo</label>
      <div class="price-input-wrap">
        <span class="price-input-prefix" aria-hidden="true">{money.symbol}</span>
        <input
          id="f-min"
          type="number"
          inputmode="decimal"
          min="0"
          placeholder={String(bounds.min)}
          value={minDraft}
          onfocus={() => (minFocused = true)}
          oninput={onMinTextInput}
          onchange={commitMinText}
          onblur={commitMinText}
        />
      </div>
    </div>
    <div class="field">
      <label for="f-max">Máximo</label>
      <div class="price-input-wrap">
        <span class="price-input-prefix" aria-hidden="true">{money.symbol}</span>
        <input
          id="f-max"
          type="number"
          inputmode="decimal"
          min="0"
          placeholder={String(bounds.max)}
          value={maxDraft}
          onfocus={() => (maxFocused = true)}
          oninput={onMaxTextInput}
          onchange={commitMaxText}
          onblur={commitMaxText}
        />
      </div>
    </div>
  </div>
</fieldset>
