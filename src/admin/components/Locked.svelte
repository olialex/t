<script lang="ts">
  import { PLAN_FEATURES, PLAN_LABEL } from '../../lib/plans.ts';
  import Icon from '../../components/Icon.svelte';
  let { feature }: { feature: string } = $props();
</script>

<div class="card page-col">
  <div class="row"><Icon name="sparkles" /><h2>{feature}: disponible desde el plan {PLAN_LABEL.premium}</h2></div>
  <ul>{#each PLAN_FEATURES.premium as f}<li>{f}</li>{/each}</ul>
  <p class="small muted">Para activarlo, escríbenos. Tus datos y productos no cambian.</p>
</div>
