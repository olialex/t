<script lang="ts">
  /** Hoja lateral sobre <dialog> nativo: foco atrapado, Esc para cerrar y fondo que cierra al tocarlo. */
  import type { Snippet } from 'svelte';
  import Icon from '../../components/Icon.svelte';

  let { open = $bindable(false), title, children, footer }: {
    open: boolean; title: string; children: Snippet; footer?: Snippet;
  } = $props();

  let el: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={el} class="sheet" aria-label={title} onclose={() => (open = false)} onclick={(e) => { if (e.target === el) open = false; }}>
  <div class="sheet-head">
    <h2>{title}</h2>
    <button class="btn ghost icon sm" type="button" aria-label="Cerrar" onclick={() => (open = false)}><Icon name="close" size={18} /></button>
  </div>
  <div class="sheet-body">{@render children()}</div>
  {#if footer}<div class="sheet-foot">{@render footer()}</div>{/if}
</dialog>
