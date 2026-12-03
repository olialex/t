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
    <strong>{badge.value}</strong>
    {#if badge.date}<span class="rate-date">· {badge.date}</span>{/if}
  </span>
{/if}

<style>
  .rate-badge { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.2rem 0.6rem; border-radius: 999px; border: 1px solid var(--line, #e5e5e5); background: var(--surface, #fff); font-size: 0.75rem; line-height: 1.3; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .rate-dot { width: 0.45rem; height: 0.45rem; border-radius: 50%; background: #16a34a; flex: none; }
  .rate-date { color: var(--muted, #666); }
  @media (max-width: 480px) { .rate-label { display: none; } }
  .rate-badge--compact .rate-label { display: none; }
</style>
