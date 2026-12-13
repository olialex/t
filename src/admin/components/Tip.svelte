<script lang="ts">
  /** Botón «?» con explicación corta. Funciona con ratón (pasar encima), teclado (Tab) y toque (tocar). Esc lo cierra. */
  let { text, label = 'Más información', align = 'center' }: { text: string; label?: string; align?: 'start' | 'center' | 'end' } = $props();
  const id = `tip-${Math.random().toString(36).slice(2, 9)}`;
  let open = $state(false);
</script>

<span class="tip" class:on={open}>
  <button
    type="button"
    class="tip-btn"
    aria-label={label}
    aria-describedby={id}
    aria-expanded={open}
    onclick={() => (open = !open)}
    onblur={() => (open = false)}
    onkeydown={(e) => { if (e.key === 'Escape') open = false; }}
  >?</button>
  <span role="tooltip" {id} class="tip-box tip-{align}">{text}</span>
</span>
