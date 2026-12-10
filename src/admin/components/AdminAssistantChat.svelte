<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import {
    MAX_ADMIN_CHARS,
    MAX_ADMIN_CSV_BYTES,
    buildExecutionPlan,
    categoryKey,
    reportFileName,
    reportToCsv,
    reportToPdfBytes,
    type AdminAttachmentInput,
    type AdminReport,
    type ResolvedAdminChange,
  } from '../../lib/ai/admin-assistant.ts';
  import {
    adminChatCacheKey,
    adminConfirmSkipKey,
    clearChatCache,
    readChatCache,
    readSkipConfirm,
    writeChatCache,
    writeSkipConfirm,
  } from '../../lib/ai/chat-cache.ts';
  import { analyzeImport } from '../../lib/product-import.ts';
  import {
    categories,
    config,
    importProducts,
    notify,
    patchProducts,
    products,
    refreshCategories,
    repo,
    saveProduct,
    tenant,
  } from '../state.ts';

  interface AdminMsg {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    attachment?: AdminAttachmentInput | null;
    attachmentSummary?: string;
    report?: AdminReport;
    changes?: ResolvedAdminChange[];
    applied?: boolean;
    error?: boolean;
  }

  let aiStatus = $state<'checking' | 'ok' | 'missing'>('checking');
  let msgs = $state<AdminMsg[]>([]);
  let text = $state('');
  let busy = $state(false);
  let applyingId = $state<string | null>(null);
  let pendingAttachment = $state<AdminAttachmentInput | null>(null);
  let attachmentNote = $state('');

  let confirmOpen = $state(false);
  let confirmMsg = $state<AdminMsg | null>(null);
  let dontAskAgain = $state(false);
  let skipConfirm = $state(false);

  let logEl: HTMLElement | undefined = $state();
  let inputEl: HTMLTextAreaElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let confirmDialogEl: HTMLDialogElement | undefined = $state();

  const slug = $derived($tenant?.slug ?? $config?.slug ?? 'demo');
  const cacheKey = $derived(adminChatCacheKey(slug));
  const skipKey = $derived(adminConfirmSkipKey(slug));

  const QUICK_PROMPTS = [
    'Dame un resumen del negocio y productos con stock bajo',
    'Genera un reporte completo del inventario en PDF',
    'Exporta un CSV con todos los productos y sus precios',
    'Propón aplicar 15% de oferta a los productos con más stock',
  ];

  function uid() {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function persistCache() {
    if (typeof localStorage === 'undefined') return;
    // Guardar solo mensajes válidos (sin errores transitorios) y CSV acotado para respetar cuota.
    const toStore = msgs
      .filter((m) => !m.error)
      .map((m) => ({
        ...m,
        attachment:
          m.attachment && m.attachment.csvText.length <= 180_000 ? m.attachment : undefined,
      }));
    writeChatCache(localStorage, cacheKey, toStore);
  }

  function clearHistory() {
    if (busy || applyingId) return;
    msgs = [];
    if (typeof localStorage !== 'undefined') clearChatCache(localStorage, cacheKey);
    if (inputEl) inputEl.style.height = 'auto';
    inputEl?.focus();
  }

  async function scrollToBottom() {
    await tick();
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    if (typeof window !== 'undefined' && logEl?.lastElementChild) {
      logEl.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
  }

  onMount(() => {
    fetch('/api/admin/assistant')
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => (aiStatus = d.configured ? 'ok' : 'missing'))
      .catch(() => (aiStatus = 'missing'));

    if (typeof localStorage !== 'undefined') {
      const cached = readChatCache<AdminMsg>(localStorage, cacheKey);
      if (cached.length) msgs = cached;
      skipConfirm = readSkipConfirm(localStorage, skipKey);
      void scrollToBottom();
    }
  });

  $effect(() => {
    if (!confirmDialogEl) return;
    if (confirmOpen && !confirmDialogEl.open) confirmDialogEl.showModal();
    else if (!confirmOpen && confirmDialogEl.open) confirmDialogEl.close();
  });

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_ADMIN_CSV_BYTES) {
      notify('El archivo pesa más de 2 MB. Divídelo en partes.', 'error');
      return;
    }
    const buf = await file.arrayBuffer();
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      content = new TextDecoder('windows-1252').decode(buf);
    }
    if (!content.trim()) {
      notify('El archivo está vacío.', 'error');
      return;
    }
    const analysis = analyzeImport(content, {
      products: $products,
      categories: $categories,
      onExisting: 'update',
    });
    pendingAttachment = { fileName: file.name, csvText: content };
    attachmentNote = analysis.fatal.length
      ? `${file.name} (revisar formato)`
      : `${file.name} · ${analysis.counts.total} filas (${analysis.counts.create} nuevos, ${analysis.counts.update} a actualizar)`;
  }

  function clearAttachment() {
    pendingAttachment = null;
    attachmentNote = '';
  }

  function downloadCsv(report: AdminReport) {
    const csv = reportToCsv(report);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = reportFileName(report, 'csv');
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadPdf(report: AdminReport) {
    const bytes = reportToPdfBytes(report, $config?.name ?? 'Mi tienda');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = reportFileName(report, 'pdf');
    a.click();
    URL.revokeObjectURL(url);
  }

  async function send(presetText?: string) {
    const content = (presetText ?? text).trim().slice(0, MAX_ADMIN_CHARS);
    if ((!content && !pendingAttachment) || busy) return;
    if (!$repo) return;

    const finalText =
      content ||
      `Analiza el archivo adjunto (${pendingAttachment?.fileName ?? 'archivo.csv'}) y propón los cambios necesarios.`;
    const attachment = pendingAttachment;
    const attSummary = attachmentNote;

    if (!presetText) {
      text = '';
      if (inputEl) inputEl.style.height = 'auto';
    }
    pendingAttachment = null;
    attachmentNote = '';

    msgs.push({
      id: uid(),
      role: 'user',
      content: finalText,
      attachment,
      attachmentSummary: attSummary || undefined,
    });
    persistCache();
    busy = true;
    void scrollToBottom();

    try {
      const history = msgs
        .filter((m) => !m.error)
        .map((m) => ({
          role: m.role,
          content: m.attachmentSummary ? `${m.content}\n[Adjunto: ${m.attachmentSummary}]` : m.content,
        }));

      const res = await $repo.aiAdminChat({
        messages: history,
        attachment,
      });

      msgs.push({
        id: uid(),
        role: 'assistant',
        content: res.text,
        report: res.report,
        changes: res.changes,
        attachment: res.changes.some((c) => c.type === 'apply_attached_csv') ? attachment : undefined,
        applied: false,
      });
      persistCache();
    } catch (e) {
      msgs.push({
        id: uid(),
        role: 'assistant',
        content: e instanceof Error ? e.message : 'No se pudo consultar al asistente IA.',
        error: true,
      });
    } finally {
      busy = false;
      void scrollToBottom();
      inputEl?.focus();
    }
  }

  function requestApply(msg: AdminMsg) {
    if (!msg.changes?.length || msg.applied || applyingId) return;
    if (skipConfirm) {
      void executeApply(msg);
      return;
    }
    confirmMsg = msg;
    dontAskAgain = false;
    confirmOpen = true;
  }

  async function confirmAndApply() {
    if (!confirmMsg) return;
    const target = confirmMsg;
    if (dontAskAgain && typeof localStorage !== 'undefined') {
      skipConfirm = true;
      writeSkipConfirm(localStorage, skipKey, true);
    }
    confirmOpen = false;
    confirmMsg = null;
    await executeApply(target);
  }

  function reactivateConfirmPrompt() {
    skipConfirm = false;
    if (typeof localStorage !== 'undefined') {
      writeSkipConfirm(localStorage, skipKey, false);
    }
    notify('Se volverá a pedir confirmación antes de aplicar cambios.');
  }

  async function executeApply(msg: AdminMsg) {
    if (!msg.changes?.length || msg.applied || !$repo) return;
    applyingId = msg.id;
    try {
      const plan = buildExecutionPlan(msg.changes, {
        products: $products,
        categories: $categories,
        attachment: msg.attachment,
        now: new Date(),
      });

      const createdCatMap = new Map<string, string>();
      const existingCatMap = new Map<string, string>();
      for (const c of $categories) {
        const parent = c.parentId ? $categories.find((x) => x.id === c.parentId) : undefined;
        existingCatMap.set(parent ? categoryKey([parent.name, c.name]) : categoryKey([c.name]), c.id);
      }

      const ensureCategoryPath = async (path: string[]): Promise<string> => {
        const k = categoryKey(path);
        const found = existingCatMap.get(k) ?? createdCatMap.get(k);
        if (found) return found;
        const parentId =
          path.length === 2
            ? existingCatMap.get(categoryKey([path[0]!])) ?? createdCatMap.get(categoryKey([path[0]!])) ?? null
            : null;
        const saved = await $repo!.saveCategory({ name: path[path.length - 1]!, parentId });
        createdCatMap.set(k, saved.id);
        return saved.id;
      };

      let catsCreated = false;
      for (const s of plan.saves) {
        if (s.createNewCategoryName && !s.draft.categoryId) {
          s.draft.categoryId = await ensureCategoryPath([s.createNewCategoryName]);
          catsCreated = true;
        }
      }
      if (plan.csvImport) {
        for (const path of plan.csvImport.newCategories) {
          await ensureCategoryPath(path);
          catsCreated = true;
        }
      }
      if (catsCreated) await refreshCategories();

      if (plan.patches.length) {
        await patchProducts(plan.patches);
      }
      for (const s of plan.saves) {
        await saveProduct(s.draft);
      }
      if (plan.csvImport) {
        const items = plan.csvImport.buildWith(
          createdCatMap,
          () => uid(),
        );
        if (items.length) await importProducts(items);
      }

      msg.applied = true;
      msgs = [...msgs];
      persistCache();
      notify(`Se aplicaron ${msg.changes.length} cambio(s) en tu tienda.`);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudieron aplicar los cambios.', 'error');
    } finally {
      applyingId = null;
    }
  }

  function resizeComposer() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 150)}px`;
  }

  function onComposerKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }
</script>

<div class="gem-shell">
  {#if aiStatus === 'missing' || msgs.length > 0 || skipConfirm}
    <div class="gem-topbar">
      <div class="gem-topbar-left">
        {#if aiStatus === 'missing'}
          <span class="chip warn" role="alert">Falta GEMINI_API_KEY en el servidor</span>
        {/if}
      </div>
      <div class="gem-topbar-actions">
        {#if skipConfirm}
          <button type="button" class="btn ghost sm" onclick={reactivateConfirmPrompt}>
            Reactivar confirmación
          </button>
        {/if}
        {#if msgs.length > 0}
          <button
            type="button"
            class="btn ghost sm"
            disabled={busy || !!applyingId}
            onclick={clearHistory}
          >
            <Icon name="trash" size={15} />
            Limpiar chat
          </button>
        {/if}
      </div>
    </div>
  {/if}

  <div class="gem-stream" bind:this={logEl} role="log" aria-live="polite">
    {#if msgs.length === 0}
      <div class="gem-welcome">
        <div class="gem-spark" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="32" height="32" fill="currentColor">
            <path d="M14 2c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12 6.2-.6 11.4-5.8 12-12Z" />
          </svg>
        </div>
        <h2 class="gem-hello">Hola, {$config?.name || 'Administrador'}</h2>
        <p class="gem-sub">
          ¿En qué trabajamos hoy? Pide reportes en PDF o CSV, sube un archivo CSV o indícame ajustes de stock y ofertas.
        </p>

        <div class="gem-chips">
          {#each QUICK_PROMPTS as qp (qp)}
            <button type="button" class="gem-chip" onclick={() => send(qp)}>
              <span>{qp}</span>
              <Icon name="right" size={14} />
            </button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="gem-thread">
        {#each msgs as m (m.id)}
          {#if m.role === 'user'}
            <article class="gem-turn is-me">
              <div class="gem-user-bubble">
                {#if m.attachmentSummary}
                  <div class="gem-att-tag">
                    <Icon name="tag" size={13} />
                    <span>{m.attachmentSummary}</span>
                  </div>
                {/if}
                <p class="gem-text">{m.content}</p>
              </div>
            </article>
          {:else}
            <article class="gem-turn is-bot">
              <div class="gem-bot-row">
                <span class="gem-bot-mark" class:is-err={m.error} aria-hidden="true">
                  <svg viewBox="0 0 28 28" width="18" height="18" fill="currentColor">
                    <path d="M14 2c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12 6.2-.6 11.4-5.8 12-12Z" />
                  </svg>
                </span>
                <div class="gem-bot-col">
                  <p class="gem-text" class:is-err-text={m.error}>{m.content}</p>

                  {#if m.report}
                    <div class="gem-card">
                      <div class="row between" style="margin-bottom:8px;gap:10px">
                        <div>
                          <strong>{m.report.title}</strong>
                          {#if m.report.subtitle}
                            <div class="small muted">{m.report.subtitle}</div>
                          {/if}
                        </div>
                        <div class="row" style="gap:6px">
                          <button type="button" class="btn sm" onclick={() => downloadPdf(m.report!)}>
                            Descargar PDF
                          </button>
                          <button type="button" class="btn ghost sm" onclick={() => downloadCsv(m.report!)}>
                            Descargar CSV
                          </button>
                        </div>
                      </div>
                      {#if m.report.summaryLines.length}
                        <ul class="adm-ai-summary">
                          {#each m.report.summaryLines as line}
                            <li>{line}</li>
                          {/each}
                        </ul>
                      {/if}
                      {#if m.report.columns.length && m.report.rows.length}
                        <div class="tablewrap" style="margin-top:10px">
                          <table class="t gem-table" style="min-width:460px">
                            <thead>
                              <tr>
                                {#each m.report.columns as col}
                                  <th>{col}</th>
                                {/each}
                              </tr>
                            </thead>
                            <tbody>
                              {#each m.report.rows.slice(0, 6) as row}
                                <tr>
                                  {#each row as cell}
                                    <td>{cell}</td>
                                  {/each}
                                </tr>
                              {/each}
                            </tbody>
                          </table>
                        </div>
                        {#if m.report.rows.length > 6}
                          <p class="hint" style="margin:8px 0 0">
                            Mostrando 6 de {m.report.rows.length} filas. Descarga el PDF o CSV para ver todo.
                          </p>
                        {/if}
                      {/if}
                    </div>
                  {/if}

                  {#if m.changes && m.changes.length > 0}
                    <div class="gem-card adm-ai-changes">
                      <div class="small muted" style="margin-bottom:6px;font-weight:600">
                        Cambios propuestos ({m.changes.length})
                      </div>
                      <ul class="adm-ai-change-list">
                        {#each m.changes as ch (ch.id)}
                          <li>
                            <strong>{ch.label}</strong>
                            <span class="muted"> — {ch.detail}</span>
                          </li>
                        {/each}
                      </ul>
                      <div class="row" style="margin-top:12px;gap:8px">
                        {#if m.applied}
                          <span class="chip ok">✓ Cambios aplicados</span>
                        {:else}
                          <button
                            type="button"
                            class="btn sm"
                            disabled={applyingId === m.id}
                            onclick={() => requestApply(m)}
                          >
                            {applyingId === m.id ? 'Aplicando…' : 'Aplicar cambios'}
                          </button>
                        {/if}
                      </div>
                    </div>
                  {/if}
                </div>
              </div>
            </article>
          {/if}
        {/each}

        {#if busy}
          <div class="gem-turn is-bot">
            <div class="gem-bot-row">
              <span class="gem-bot-mark" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="18" height="18" fill="currentColor">
                  <path d="M14 2c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12 6.2-.6 11.4-5.8 12-12Z" />
                </svg>
              </span>
              <span class="muted small" style="padding-top:2px">Analizando datos de tu tienda…</span>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <footer class="gem-composer-wrap">
    <form class="gem-composer adm-ai-form" onsubmit={(e) => { e.preventDefault(); void send(); }}>
      {#if pendingAttachment}
        <div class="adm-ai-pending-file">
          <span class="chip accent">{attachmentNote || pendingAttachment.fileName}</span>
          <button type="button" class="btn ghost sm" onclick={clearAttachment} aria-label="Quitar archivo">
            Quitar
          </button>
        </div>
      {/if}

      <label class="sr-only" for="adm-ai-input">Escribe tu consulta o orden</label>
      <textarea
        id="adm-ai-input"
        bind:this={inputEl}
        bind:value={text}
        rows="1"
        maxlength={MAX_ADMIN_CHARS}
        placeholder="Pregúntale al asistente o sube un CSV…"
        oninput={resizeComposer}
        onkeydown={onComposerKey}
      ></textarea>

      <div class="gem-composer-bar">
        <div class="row" style="gap:8px">
          <button
            type="button"
            class="btn ghost sm"
            title="Subir archivo CSV con productos o modificaciones"
            onclick={() => fileInput?.click()}
            disabled={busy}
          >
            <Icon name="plus" size={16} />
            Subir CSV
          </button>
          <span class="hint gem-hint-desktop">Historial guardado por 2 horas</span>
        </div>
        <input
          bind:this={fileInput}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          hidden
          onchange={(e) => {
            const t = e.currentTarget;
            void handleFileSelect(t.files?.[0]);
            t.value = '';
          }}
        />
        <button
          type="submit"
          class="btn sm gem-send-btn"
          disabled={busy || (!text.trim() && !pendingAttachment)}
        >
          <Icon name="send" size={15} />
          Enviar
        </button>
      </div>
    </form>
  </footer>
</div>

<!-- Modal de confirmación antes de aplicar cambios propuestos por la IA -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={confirmDialogEl}
  class="confirm-dlg"
  aria-labelledby="ai-apply-title"
  aria-describedby="ai-apply-msg"
  onclose={() => { confirmOpen = false; }}
  onclick={(e) => { if (e.target === confirmDialogEl) confirmOpen = false; }}
>
  <div class="confirm-head">
    <h2 id="ai-apply-title">Confirmar cambios</h2>
  </div>
  <div id="ai-apply-msg" class="confirm-body">
    <p style="margin:0 0 10px">
      ¿Estás seguro de que deseas aplicar {confirmMsg?.changes?.length === 1 ? 'este cambio' : `estos ${confirmMsg?.changes?.length ?? 0} cambios`} en tu tienda?
    </p>
    {#if confirmMsg?.changes?.length}
      <ul class="adm-ai-modal-list">
        {#each confirmMsg.changes.slice(0, 5) as ch (ch.id)}
          <li><b>{ch.label}</b>: {ch.detail}</li>
        {/each}
        {#if confirmMsg.changes.length > 5}
          <li class="muted">… y {confirmMsg.changes.length - 5} más</li>
        {/if}
      </ul>
    {/if}
    <label class="switch" style="margin-top:10px;min-height:32px">
      <input type="checkbox" bind:checked={dontAskAgain} />
      <span class="small">No volver a preguntar</span>
    </label>
  </div>
  <div class="confirm-foot">
    <button type="button" class="btn ghost" onclick={() => { confirmOpen = false; }}>Cancelar</button>
    <button type="button" class="btn" onclick={() => confirmAndApply()}>Aplicar cambios</button>
  </div>
</dialog>

<style>
  .gem-shell {
    flex: 1;
    min-height: calc(100dvh - 120px);
    width: 100%;
    display: flex;
    flex-direction: column;
  }
  .gem-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    width: 100%;
    max-width: 860px;
    margin: 0 auto 8px;
  }
  .gem-topbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
  .gem-stream {
    flex: 1;
    width: 100%;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    padding: 8px 0 16px;
  }
  .gem-welcome {
    margin: auto;
    width: 100%;
    max-width: 720px;
    padding: 24px 8px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .gem-spark {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    color: var(--a-accent);
    background: var(--a-accent-soft);
    margin-bottom: 14px;
  }
  .gem-hello {
    margin: 0;
    font-size: clamp(1.55rem, 2.8vw, 2.1rem);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.15;
    text-wrap: balance;
  }
  .gem-sub {
    margin: 10px 0 0;
    max-width: 54ch;
    color: var(--a-muted);
    font-size: 0.95rem;
    line-height: 1.5;
  }
  .gem-chips {
    margin-top: 22px;
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .gem-chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 13px 15px;
    border-radius: 14px;
    border: 1px solid var(--a-line);
    background: var(--a-surface);
    color: var(--a-text);
    text-align: left;
    font-size: 0.88rem;
    line-height: 1.35;
    cursor: pointer;
    transition: border-color 140ms ease, background-color 140ms ease;
  }
  .gem-chip:hover {
    border-color: var(--a-accent);
    background: var(--a-accent-soft);
  }
  .gem-chip span {
    flex: 1;
    min-width: 0;
  }
  .gem-thread {
    width: 100%;
    max-width: 860px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .gem-turn {
    display: flex;
    flex-direction: column;
  }
  .gem-turn.is-me {
    align-items: flex-end;
  }
  .gem-user-bubble {
    max-width: min(82%, 620px);
    padding: 10px 15px;
    border-radius: 18px;
    border-bottom-right-radius: 5px;
    background: var(--a-accent-soft);
    color: var(--a-text);
    border: 1px solid color-mix(in srgb, var(--a-accent) 22%, var(--a-line));
  }
  .gem-att-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.78rem;
    color: var(--a-muted);
    margin-bottom: 4px;
  }
  .gem-bot-row {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
  }
  .gem-bot-mark {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    color: var(--a-accent);
    background: var(--a-accent-soft);
    margin-top: 1px;
  }
  .gem-bot-mark.is-err {
    color: var(--a-bad);
    background: var(--a-bad-bg);
  }
  .gem-bot-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .gem-text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.58;
    font-size: 0.95rem;
  }
  .gem-text.is-err-text {
    color: var(--a-bad);
  }
  .gem-card {
    width: 100%;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid var(--a-line);
    background: var(--a-surface);
  }
  .gem-table td {
    font-variant-numeric: tabular-nums;
  }
  .adm-ai-summary,
  .adm-ai-change-list,
  .adm-ai-modal-list {
    margin: 4px 0 0;
    padding-left: 18px;
    display: grid;
    gap: 4px;
    font-size: 0.88rem;
  }
  .gem-composer-wrap {
    position: sticky;
    bottom: 0;
    width: 100%;
    max-width: 860px;
    margin: 0 auto;
    padding-top: 8px;
    background: linear-gradient(to top, var(--a-bg) 82%, transparent);
  }
  .gem-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px 10px 16px;
    border-radius: 20px;
    border: 1px solid var(--a-line);
    background: var(--a-surface);
    box-shadow: 0 2px 12px rgb(0 0 0 / 0.05);
    transition: border-color 140ms ease;
  }
  .gem-composer:focus-within {
    border-color: var(--a-accent);
  }
  .gem-composer textarea {
    width: 100%;
    min-height: 28px;
    max-height: 150px;
    padding: 4px 0;
    border: 0;
    background: transparent;
    resize: none;
    line-height: 1.45;
  }
  .gem-composer textarea:focus {
    outline: none;
  }
  .adm-ai-pending-file {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .gem-composer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .gem-send-btn {
    border-radius: 99px;
    padding: 0 14px;
  }
  @media (max-width: 820px) {
    .gem-shell {
      min-height: 0;
    }
    .gem-stream {
      flex: 1 0 auto;
      overflow-y: visible;
      padding: 2px 0 6px;
    }
    .gem-welcome {
      margin: 2px auto auto;
      padding: 2px 2px 6px;
    }
    .gem-spark {
      width: 36px;
      height: 36px;
      border-radius: 11px;
      margin-bottom: 6px;
    }
    .gem-hello {
      font-size: 1.42rem;
    }
    .gem-sub {
      margin-top: 6px;
      font-size: 0.88rem;
      line-height: 1.38;
    }
    .gem-chips {
      grid-template-columns: 1fr;
      margin-top: 10px;
      gap: 6px;
    }
    .gem-chip {
      padding: 9px 12px;
      font-size: 0.84rem;
      border-radius: 12px;
    }
    .gem-hint-desktop {
      display: none;
    }
    .gem-composer-wrap {
      position: static;
      margin-top: 6px;
      padding-top: 2px;
      background: transparent;
    }
    .gem-composer {
      padding: 8px 10px 8px 14px;
      gap: 6px;
      border-radius: 18px;
    }
  }
</style>

