<script lang="ts">
  let { dirty, busy = false, onsave, ondiscard }: { dirty: boolean; busy?: boolean; onsave: () => void; ondiscard: () => void } = $props();
</script>

{#if dirty}
  <div class="savebar" role="region" aria-label="Cambios sin publicar">
    <span>Tienes cambios sin publicar</span>
    <span class="row">
      <button class="btn ghost sm" type="button" onclick={ondiscard} disabled={busy}>Descartar</button>
      <button class="btn sm" type="button" onclick={onsave} disabled={busy}>{busy ? 'Publicando…' : 'Publicar'}</button>
    </span>
  </div>
{/if}
