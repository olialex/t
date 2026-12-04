<script lang="ts">
  /** Diálogo de confirmación accesible sobre <dialog> nativo (reemplaza window.confirm dentro de iframes). */
  let {
    open = $bindable(false),
    title,
    message,
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
    danger = true,
    busy = false,
    onconfirm,
    oncancel,
  }: {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    busy?: boolean;
    onconfirm: () => void | Promise<void>;
    oncancel?: () => void;
  } = $props();

  let el: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  function cancel() {
    if (busy) return;
    open = false;
    oncancel?.();
  }

  async function accept() {
    if (busy) return;
    await onconfirm();
    open = false;
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={el}
  class="confirm-dlg"
  aria-labelledby="cdlg-title"
  aria-describedby="cdlg-msg"
  onclose={cancel}
  onclick={(e) => { if (e.target === el) cancel(); }}
>
  <div class="confirm-head">
    <h2 id="cdlg-title">{title}</h2>
  </div>
  <p id="cdlg-msg" class="confirm-body">{message}</p>
  <div class="confirm-foot">
    <button type="button" class="btn ghost" disabled={busy} onclick={cancel}>{cancelLabel}</button>
    <button type="button" class={`btn ${danger ? 'danger' : ''}`} disabled={busy} onclick={accept}>
      {busy ? 'Procesando…' : confirmLabel}
    </button>
  </div>
</dialog>
