<script lang="ts">
  import { describeSync, type OutboxSnapshot } from '../../lib/sync/outbox.ts';

  /**
   * Indicador fijo de la barra superior: "Todo guardado" / "Guardando…" / "Sin conexión · 2 sin guardar".
   * Tiene ancho mínimo para que el texto nunca empuje ni mueva lo demás.
   * Si hay novedades retenidas del servidor, ofrece "Actualizar".
   */
  let { snap, connection = 'live', held = 0, onrefresh }: {
    snap: OutboxSnapshot;
    connection?: 'connecting' | 'live' | 'offline';
    held?: number;
    onrefresh?: () => void;
  } = $props();

  const text = $derived(describeSync(snap, connection));
  const bad = $derived(snap.state === 'offline' || snap.state === 'retrying' || (snap.state === 'idle' && connection === 'offline'));
</script>

<span class="syncchip" role="status" aria-live="polite">
  <span class="dot" class:live={!bad && snap.state === 'idle' && connection === 'live'} class:offline={bad}></span>{text}
</span>
{#if held > 0 && onrefresh}
  <button type="button" class="btn ghost sm" onclick={onrefresh}>Actualizar ({held})</button>
{/if}
