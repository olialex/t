<script lang="ts">
  import type { MoneyConfig } from '../types.ts';
  import { formatRateBadge } from '../lib/format.ts';

  let { money, compact = false }: { money: MoneyConfig; compact?: boolean } = $props();
  const badge = $derived(formatRateBadge(money));
</script>

{#if badge}
  <span class="rate-badge" class:rate-badge--compact={compact} title="Tasa oficial del día (BCV)">
    <span class="rate-dot" aria-hidden="true"></span>
    <span class="rate-label">Dólar BCV</span>
    <span class="rate-label-short">BCV</span>
    <strong>{badge.value}</strong>
    {#if badge.date}<span class="rate-date">· {badge.date}</span>{/if}
  </span>
{/if}

<style>
  .rate-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.24rem 0.65rem;
    border-radius: 999px;
    border: 1px solid var(--line, #e5e5e5);
    background: var(--surface, #f6f6f8);
    color: var(--text, #111217);
    font-size: 0.75rem;
    line-height: 1.3;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  :global(.site-header) .rate-badge {
    border-color: var(--header-line, var(--line));
    background: color-mix(in srgb, var(--header-text, var(--text)) 8%, var(--header-bg, var(--surface)));
    color: var(--header-text, var(--text));
  }
  .rate-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
    background: #22c55e;
    box-shadow: 0 0 0 2px color-mix(in srgb, #22c55e 22%, transparent);
    flex: none;
  }
  .rate-label-short {
    display: none;
    color: var(--muted, #575866);
    font-weight: 600;
  }
  .rate-date { color: var(--muted, #575866); }
  :global(.site-header) .rate-label-short,
  :global(.site-header) .rate-date { color: var(--header-muted, var(--muted)); }
  @media (max-width: 480px) {
    .rate-label,
    .rate-date { display: none; }
    .rate-label-short { display: inline; }
  }
  .rate-badge--compact .rate-label,
  .rate-badge--compact .rate-date { display: none; }
  .rate-badge--compact .rate-label-short { display: inline; }
</style>
