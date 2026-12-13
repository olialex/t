<script lang="ts">
  import Tip from './Tip.svelte';
  /**
   * Importar productos desde CSV: pegar el texto (Excel / Google Sheets) o elegir un archivo.
   * Primero se REVISA todo (vista previa fila por fila); solo al pulsar «Importar» se guarda, en segundo plano.
   * La lógica está en lib/product-import.ts (con tests); aquí solo se dibuja.
   */
  import { tick } from 'svelte';
  import Sheet from './Sheet.svelte';
  import Icon from '../../components/Icon.svelte';
  import { allowed, categories, importProducts, notify, products, refreshCategories, repo } from '../state.ts';
  import {
    FIELD_LABEL, IMPORT_LIMIT, MAX_IMPORT_BYTES, analyzeImport, buildProducts, categoryKey, templateCsv,
    type ColumnMap, type ImportField,
  } from '../../lib/product-import.ts';

  let { open = $bindable(false) }: { open: boolean } = $props();

  let text = $state('');
  let fileName = $state('');
  let onExisting = $state<'update' | 'skip'>('update');
  let headerMode = $state<'auto' | 'yes' | 'no'>('auto');
  let mapOverride = $state<ColumnMap | null>(null);
  let onlyProblems = $state(false);
  let busy = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let report: HTMLElement | undefined = $state();

  const FIELDS = Object.keys(FIELD_LABEL) as ImportField[];
  const SHOWN = 100;

  const analysis = $derived(
    text.trim()
      ? analyzeImport(text, {
          products: $products,
          categories: $categories,
          onExisting,
          hasHeader: headerMode === 'auto' ? undefined : headerMode === 'yes',
          mapping: mapOverride ?? undefined,
        })
      : null,
  );
  const ready = $derived(analysis ? analysis.counts.create + analysis.counts.update : 0);
  const list = $derived(analysis ? analysis.rows.filter((r) => !onlyProblems || r.status !== 'ok' || r.issues.length > 0) : []);
  const canImport = $derived($allowed('products_edit'));

  function reset() {
    text = ''; fileName = ''; mapOverride = null; headerMode = 'auto'; onlyProblems = false;
  }
  function onText(e: Event) {
    text = (e.currentTarget as HTMLTextAreaElement).value;
    fileName = '';
    mapOverride = null;
  }

  async function readFile(file: File) {
    if (file.size > MAX_IMPORT_BYTES) return notify('El archivo pesa más de 5 MB. Divídelo en partes.', 'error');
    const buf = await file.arrayBuffer();
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      content = new TextDecoder('windows-1252').decode(buf); // CSV guardado por Excel sin UTF-8
    }
    text = content;
    fileName = file.name;
    mapOverride = null;
    await tick();
    report?.focus();
  }

  function setColumn(i: number, field: ImportField | '') {
    const next = [...(analysis?.mapping ?? [])] as ColumnMap;
    if (field) next.forEach((f, k) => { if (f === field && k !== i) next[k] = ''; });
    next[i] = field;
    mapOverride = next;
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-productos.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function run() {
    if (!analysis || ready === 0 || busy) return;
    busy = true;
    try {
      // 1) Categorías nuevas (padres primero). Se crean ya, porque los productos necesitan su id.
      const created = new Map<string, string>();
      const existing = new Map<string, string>();
      for (const c of $categories) {
        const parent = c.parentId ? $categories.find((x) => x.id === c.parentId) : undefined;
        existing.set(parent ? categoryKey([parent.name, c.name]) : categoryKey([c.name]), c.id);
      }
      for (const path of analysis.newCategories) {
        const key = categoryKey(path);
        const parentId = path.length === 2 ? (existing.get(categoryKey([path[0]!])) ?? created.get(categoryKey([path[0]!])) ?? null) : null;
        const saved = await $repo!.saveCategory({ name: path[path.length - 1]!, parentId });
        created.set(key, saved.id);
      }
      if (analysis.newCategories.length) await refreshCategories();

      // 2) Productos: se ven al instante y se envían en segundo plano, en lotes.
      const items = buildProducts(analysis, {
        products: $products,
        categories: $categories,
        createdCategoryIds: created,
        newId: () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`),
        now: new Date(),
      });
      if (items.some((p) => !p.categoryId)) throw new Error('No se pudo crear una categoría. Inténtalo de nuevo.');
      await importProducts(items);
      reset();
      open = false;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo importar.', 'error');
    } finally {
      busy = false;
    }
  }

  const STATUS: Record<string, [string, string]> = { ok: ['ok', 'Correcta'], warn: ['warn', 'Aviso'], error: ['bad', 'Error'], skip: ['', 'Omitida'] };
</script>

<Sheet bind:open title="Importar productos">
  {#if !canImport}
    <p class="muted">Solo el dueño de la tienda puede importar productos.</p>
  {:else}
    <p class="small muted" style="margin:0 0 8px">Pega filas de Excel o Sheets, o elige un CSV. Hasta {IMPORT_LIMIT} por vez. <Tip text="Primero verás una revisión: no se guarda nada hasta que pulses «Importar»." label="Ayuda: importar" /></p>

    <div class="field">
      <span class="label-row"><label for="imp-text">Tus productos</label><Tip text="La primera fila debe tener los títulos de las columnas (nombre, precio, stock, categoría…). El separador se detecta solo." label="Ayuda: formato" /></span>
      <textarea id="imp-text" rows="6" spellcheck="false" placeholder={'nombre;precio;stock;categoría\nCamiseta básica;12,50;30;Ropa > Camisetas'} value={text} oninput={onText}></textarea>
    </div>

    <div class="row" style="margin-bottom:14px">
      <button type="button" class="btn ghost sm" onclick={() => fileInput?.click()}><Icon name="plus" size={16} />Elegir archivo CSV</button>
      <input bind:this={fileInput} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onchange={(e) => { const t = e.currentTarget; const f = t.files?.[0]; if (f) void readFile(f); t.value = ''; }} />
      <button type="button" class="btn ghost sm" onclick={downloadTemplate}>Descargar plantilla</button>
      {#if fileName}<span class="chip">{fileName}</span>{/if}
      {#if text}<button type="button" class="btn ghost sm" onclick={reset}>Empezar de nuevo</button>{/if}
    </div>

    {#if analysis}
      <div bind:this={report} tabindex="-1" aria-live="polite">
        {#if analysis.fatal.length}
          <div class="card imp-fatal" role="alert">
            {#each analysis.fatal as f}<p>{f}</p>{/each}
          </div>
        {/if}

        {#if analysis.headers.length}
          <h3 style="margin:8px 0">¿Qué es cada columna?</h3>
          <div class="field" style="margin-bottom:8px">
            <label for="imp-hdr">Primera fila</label>
            <select id="imp-hdr" bind:value={headerMode} style="max-width:320px">
              <option value="auto">Detectar automáticamente</option>
              <option value="yes">Son los títulos de las columnas</option>
              <option value="no">Ya es un producto (no hay títulos)</option>
            </select>
          </div>
          <div class="imp-map">
            {#each analysis.headers as h, i}
              <div class="field">
                <label for={`imp-col-${i}`}>{h.slice(0, 40) || `Columna ${i + 1}`}</label>
                <select id={`imp-col-${i}`} value={analysis.mapping[i] ?? ''} onchange={(e) => setColumn(i, e.currentTarget.value as ImportField | '')}>
                  <option value="">No importar</option>
                  {#each FIELDS as f}<option value={f}>{FIELD_LABEL[f]}</option>{/each}
                </select>
              </div>
            {/each}
          </div>
        {/if}

        {#if !analysis.fatal.length}
          <div class="field" style="margin:8px 0 12px">
            <label for="imp-exist">Si un producto ya existe en tu tienda (mismo SKU o mismo nombre)</label>
            <select id="imp-exist" bind:value={onExisting} style="max-width:320px">
              <option value="update">Actualizarlo con los datos del archivo</option>
              <option value="skip">Omitirlo (dejarlo como está)</option>
            </select>
          </div>

          <div class="row imp-sum" role="status">
            <span class="chip ok">{analysis.counts.create} nuevos</span>
            <span class="chip accent">{analysis.counts.update} a actualizar</span>
            <span class="chip warn">{analysis.counts.warn} con avisos</span>
            <span class="chip bad">{analysis.counts.error} con errores</span>
            {#if analysis.counts.skip}<span class="chip">{analysis.counts.skip} omitidos</span>{/if}
          </div>
          {#if analysis.newCategories.length}
            <p class="hint">Se crearán {analysis.newCategories.length} categoría(s): {analysis.newCategories.map((p) => p.join(' > ')).join(', ')}.</p>
          {/if}
          {#if analysis.counts.error}<p class="hint">Las filas con error no se importan; las demás sí. Corrige el archivo y vuelve a pegarlo si quieres incluirlas.</p>{/if}

          <label class="switch" style="margin:8px 0"><input type="checkbox" bind:checked={onlyProblems} />Ver solo filas con avisos o errores</label>

          <div class="tablewrap">
            <table class="t">
              <caption class="sr-only">Vista previa de la importación</caption>
              <thead><tr><th>Fila</th><th>Producto</th><th class="right">Precio</th><th>Categoría</th><th>Revisión</th></tr></thead>
              <tbody>
                {#each list.slice(0, SHOWN) as r (r.line)}
                  <tr>
                    <td>{r.line}</td>
                    <td>{r.data.name ?? '—'}</td>
                    <td class="right">{r.data.price ?? '—'}</td>
                    <td>{r.category?.join(' > ') ?? '—'}</td>
                    <td>
                      <span class={`chip ${STATUS[r.status]![0]}`}>{STATUS[r.status]![1]}</span>
                      {#if r.issues.length}<div class="small muted">{r.issues.join(' ')}</div>{/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if list.length > SHOWN}<p class="hint">Se muestran las primeras {SHOWN} filas de {list.length}. Todas se revisan al importar.</p>{/if}
        {/if}
      </div>
    {/if}
  {/if}

  {#snippet footer()}
    <button type="button" class="btn ghost" onclick={() => (open = false)}>Cancelar</button>
    <button type="button" class="btn" disabled={!canImport || ready === 0 || busy} onclick={run}>
      {busy ? 'Preparando…' : ready > 0 ? `Importar ${ready} producto${ready === 1 ? '' : 's'}` : 'Importar'}
    </button>
  {/snippet}
</Sheet>

<style>
  .imp-map { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0 12px; }
  .imp-fatal { border-color: var(--a-bad); color: var(--a-bad); margin-bottom: 12px; }
  .imp-fatal p { margin: 0 0 4px; }
  .imp-sum { gap: 8px; margin-bottom: 6px; }
</style>
