<script lang="ts">
  /**
   * Envoltorio reutilizable sobre <dialog> nativo.
   * El navegador ya se encarga de: atrapar el foco, cerrar con Esc, marcar el resto como inerte
   * y devolver el foco al botón que lo abrió. Nosotros solo añadimos: clic en el fondo para
   * cerrar y bloqueo del scroll de la página.
   */
  import type { Snippet } from 'svelte';
  import { panel, closePanel, type Panel } from '../stores/index.ts';

  let {
    id,
    variant,
    label,
    children,
  }: { id: Exclude<Panel, null>; variant: 'right' | 'sheet' | 'modal'; label: string; children: Snippet } =
    $props();

  let el: HTMLDialogElement | undefined = $state();

  // Cuando el store cambia, abrimos o cerramos el <dialog> que corresponde.
  $effect(() => {
    if (!el) return;
    const shouldOpen = $panel === id;
    if (shouldOpen && !el.open) {
      el.showModal();
      document.documentElement.classList.add('is-locked');
    } else if (!shouldOpen && el.open) {
      el.close();
    }
  });

  function onClose() {
    // Esc o cierre nativo: sincronizamos el store y soltamos el bloqueo de scroll.
    if ($panel === id) closePanel();
    if (!document.querySelector('dialog[open]')) {
      document.documentElement.classList.remove('is-locked');
    }
  }

  function onBackdrop(event: MouseEvent) {
    // Un clic directamente sobre <dialog> (no sobre su contenido) es un clic en el fondo.
    if (event.target === el) closePanel();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={el} class={`dlg dlg--${variant}`} aria-label={label} onclose={onClose} onclick={onBackdrop}>
  <div class="dlg-shell">
    {@render children()}
  </div>
</dialog>
