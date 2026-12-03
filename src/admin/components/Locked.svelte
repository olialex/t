<script lang="ts">
  import { PLAN_FEATURES, PLAN_LABEL } from '../../lib/plans.ts';
  import Icon from '../../components/Icon.svelte';
  let { feature }: { feature: string } = $props();
</script>

<div class="card" style="max-width:560px">
  <div class="row"><Icon name="sparkles" /><h2>{feature} es parte del plan {PLAN_LABEL.premium}</h2></div>
  <p class="muted">Con el plan Premium tu tienda incluye:</p>
  <ul>{#each PLAN_FEATURES.premium as f}<li>{f}</li>{/each}</ul>
  <p class="small muted">Para activarlo, escríbenos y lo habilitamos en tu cuenta. Tus datos y productos no cambian.</p>
</div>
