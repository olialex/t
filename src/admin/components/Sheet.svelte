<script lang="ts">
  /**
   * Hoja lateral sobre <dialog> nativo: foco atrapado, Esc para cerrar y fondo que cierra al tocarlo.
   * Si `dirty` es true (hay cambios sin guardar), cerrar (X, Esc, fondo o «Cancelar» del pie) pregunta antes:
   * Guardar · Cerrar sin guardar · Cancelar (seguir editando). Sin `onsave`, se ofrece solo Cerrar / Seguir editando.
   * El pie recibe `close()` para que sus botones pasen por la misma pregunta.
   */
  import type { Snippet } from 'svelte';
  import Icon from '../../components/Icon.svelte';

  let { open = $bindable(false), title, children, footer, dirty = false, onsave }: {
    open: boolean; title: string; children: Snippet; footer?: Snippet<[() => void]>;
    dirty?: boolean; onsave?: () => void | Promise<void>;
  } = $props();

  let el: HTMLDialogElement | undefined = $state();
  let asking = $state(false);
  let saving = $state(false);
  let stayBtn: HTMLButtonElement | undefined = $state();

  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
    if (!open) asking = false;
  });

  // Al abrir la pregunta, el foco va a «Cancelar» (la opción segura).
  $effect(() => { if (asking) stayBtn?.focus(); });

  function requestClose() {
    if (saving) return;
    if (dirty) asking = true;
    else open = false;
  }
  function discard() { asking = false; open = false; }
  async function saveAndClose() {
    if (!onsave || saving) return;
    saving = true;
    try { await onsave(); } finally { saving = false; asking = false; }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={el} class="sheet" aria-label={title}
  oncancel={(e) => { e.preventDefault(); if (asking) asking = false; else requestClose(); }}
  onclose={() => (open = false)}
  onclick={(e) => { if (e.target === el) requestClose(); }}>
  <div class="sheet-head">
    <h2>{title}</h2>
    <button class="btn ghost icon sm" type="button" aria-label="Cerrar" onclick={requestClose}><Icon name="close" size={18} /></button>
  </div>
  <div class="sheet-body" inert={asking}>{@render children()}</div>
  {#if footer}<div class="sheet-foot" inert={asking}>{@render footer(requestClose)}</div>{/if}

  {#if asking}
    <div class="sheet-ask" role="alertdialog" aria-modal="true" aria-labelledby="sheet-ask-t" aria-describedby="sheet-ask-m">
      <div class="sheet-ask-box">
        <h3 id="sheet-ask-t">¿Cerrar sin guardar?</h3>
        <p id="sheet-ask-m">Tienes cambios sin guardar. Si cierras ahora, se perderán.</p>
        <div class="sheet-ask-btns">
          {#if onsave}<button type="button" class="btn" disabled={saving} onclick={saveAndClose}>{saving ? 'Guardando…' : 'Guardar'}</button>{/if}
          <button type="button" class="btn danger" disabled={saving} onclick={discard}>Cerrar sin guardar</button>
          <button type="button" class="btn ghost" bind:this={stayBtn} disabled={saving} onclick={() => (asking = false)}>Cancelar</button>
        </div>
      </div>
    </div>
  {/if}
</dialog>
