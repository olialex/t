<script lang="ts">
  /** «Tu plan»: solo lo que la tienda tiene incluido. Lista corta con tooltips; nada bloqueado ni invitaciones a mejorar. */
  import { AI_LABEL, GROUPS, OWNER_CAPABILITIES, PACKAGES, formatValue, isIncluded, type PackageId } from '../../lib/service.ts';
  import type { AiPlan } from '../../lib/ai/product-photo.ts';
  import Tip from './Tip.svelte';

  let { pkg, ai = 'off' }: { pkg: PackageId; ai?: AiPlan } = $props();
  const groups = $derived(
    GROUPS.map((g) => ({ g, items: OWNER_CAPABILITIES.filter((c) => c.group === g && c.enforced !== 'plan' && isIncluded(c, pkg)) })).filter((x) => x.items.length),
  );
  const aiLabel = $derived(pkg === 'pro' ? AI_LABEL.pro : AI_LABEL[ai]);
</script>

<div class="plan-head">
  <span class="chip accent">Plan {PACKAGES[pkg].label}</span>
  <span class="chip">{aiLabel}</span>
</div>

<div class="plan-grid">
  {#each groups as grp (grp.g)}
    <section aria-label={grp.g}>
      <h3 class="plan-g">{grp.g}</h3>
      <ul class="plan-list">
        {#each grp.items as c (c.id)}
          <li>
            <span class="plan-mark" aria-hidden="true">✓</span>
            <span class="plan-txt">{c.label}{#if typeof c.by[pkg] !== 'boolean'} <b>· {formatValue(c.by[pkg])}</b>{/if}</span>
            <Tip text={c.tip} label={`Qué es: ${c.label}`} align="end" />
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</div>
