<script lang="ts">
  import type { OwnerCredentials } from '../types.ts';

  let { owner, storeUrl, panelUrl }: { owner: OwnerCredentials; storeUrl?: string; panelUrl?: string } = $props();
  let copied = $state(false);

  const text = $derived(
    [
      storeUrl ? `Tu tienda: ${storeUrl}` : '',
      panelUrl ? `Tu panel: ${panelUrl}` : '',
      `Correo: ${owner.email}`,
      owner.password ? `Contraseña temporal: ${owner.password}` : 'Entra con tu contraseña de siempre.',
    ].filter(Boolean).join('\n'),
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false; // el texto está en pantalla y se puede seleccionar a mano
    }
  }
</script>

<div class="cred">
  {#if storeUrl}<span class="small muted">Tienda: {storeUrl}</span>{/if}
  <span class="small muted">Correo: {owner.email}</span>
  {#if owner.password}
    <span class="small muted">Contraseña temporal (solo se muestra ahora):</span>
    <code>{owner.password}</code>
  {:else}
    <span class="small">Ese correo ya tenía cuenta: usa su contraseña actual.</span>
  {/if}
  <button type="button" class="btn ghost sm" style="width:fit-content" onclick={copy}>{copied ? 'Copiado' : 'Copiar para enviar por WhatsApp'}</button>
</div>
