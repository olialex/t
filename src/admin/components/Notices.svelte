<script lang="ts">
  import { notices } from '../state.ts';
</script>

<!-- aria-live: los lectores de pantalla anuncian los avisos sin quitar el foco -->
<div class="toasts" role="status" aria-live="polite">
  {#each $notices as n (n.id)}
    <div class="toast" class:error={n.kind === 'error'}>{n.text}</div>
  {/each}
</div>
