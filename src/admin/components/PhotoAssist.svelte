<script lang="ts">
  /**
   * «Rellenar con fotos (IA)»: la persona toma 1–3 fotos del producto y su etiqueta; la IA lee los datos y (según el plan)
   * deja la foto principal en fondo blanco. NADA se publica solo: los datos caen en el formulario y se revisan.
   * Solo se rellenan campos vacíos (no pisa lo que ya escribiste).
   */
  import Icon from '../../components/Icon.svelte';
  import { THUMB, compressToWebp, imageFileName, validateImageFile } from '../../lib/image.ts';
  import { MAX_PHOTOS, mergeIntoDraft, type DraftPatch } from '../../lib/ai/product-photo.ts';
  import { categories, notify, repo } from '../state.ts';
  import type { Img } from '../../types.ts';

  let {
    current,
    images = $bindable([]),
    onapply,
  }: {
    /** Lo que ya hay en el formulario (para no pisarlo). */
    current: { name: string; subtitle?: string; description?: string; categoryId: string; price: number; options: { name: string; values: unknown[] }[]; specs?: { label: string; value: string }[]; seo?: { title?: string; description?: string } };
    images: Img[];
    onapply: (patch: DraftPatch) => void;
  } = $props();

  let open = $state(false);
  let files = $state<File[]>([]);
  let previews = $state<string[]>([]);
  let hint = $state('');
  let clean = $state(true);
  let overwrite = $state(false);
  let busy = $state(false);
  let step = $state('');
  let summary = $state<{ filled: string[]; missing: string[]; warnings: string[]; left: { scans: number; images: number } } | null>(null);
  let input: HTMLInputElement | undefined = $state();

  function pick(list: FileList | null) {
    for (const f of [...(list ?? [])]) {
      if (files.length >= MAX_PHOTOS) { notify(`Máximo ${MAX_PHOTOS} fotos.`, 'error'); break; }
      const problem = validateImageFile(f);
      if (problem) { notify(problem, 'error'); continue; }
      files = [...files, f];
      previews = [...previews, URL.createObjectURL(f)];
    }
  }
  function drop(i: number) {
    URL.revokeObjectURL(previews[i]!);
    files = files.filter((_, k) => k !== i);
    previews = previews.filter((_, k) => k !== i);
  }
  function reset() {
    previews.forEach((u) => URL.revokeObjectURL(u));
    files = []; previews = []; hint = ''; summary = null;
  }

  const toBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
      r.onerror = () => reject(new Error('No se pudo leer la foto.'));
      r.readAsDataURL(blob);
    });
  const fromBase64 = (data: string, mime: string) => {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  };

  /** Sube una foto como las de siempre (WebP + miniatura) y devuelve la imagen del producto. */
  async function upload(blob: Blob, name: string, n: number, alt: string): Promise<Img> {
    const webp = await compressToWebp(blob);
    const fileName = imageFileName(name || 'producto', n);
    const img: Img = { src: await $repo!.uploadImage(webp, fileName, 'product'), alt };
    try { img.thumb = await $repo!.uploadImage(await compressToWebp(blob, THUMB.max, THUMB.quality, THUMB.maxBytes), fileName.replace(/(\.webp)$/, '-thumb$1'), 'product'); } catch { /* sin miniatura */ }
    return img;
  }

  async function analyze() {
    if (busy || !files.length) return;
    busy = true; summary = null;
    try {
      step = 'Preparando fotos…';
      const photos = await Promise.all(files.map(async (f) => ({ mime: 'image/webp', data: await toBase64(await compressToWebp(f, 1280, 0.8, 1_200_000)) })));
      step = clean ? 'La IA está leyendo la etiqueta y limpiando el fondo (puede tardar ~20 s)…' : 'La IA está leyendo la etiqueta…';
      const res = await $repo!.aiProductFromPhotos({ photos, hint, cleanBackground: clean, categories: $categories.map((c) => ({ id: c.id, name: c.name })) });

      const { patch, filled } = mergeIntoDraft(current, res.product, overwrite);
      onapply(patch);

      step = 'Guardando fotos…';
      const alt = patch.name ?? current.name ?? res.product.name;
      const room = Math.max(0, 6 - images.length);
      const add: Img[] = [];
      let n = images.length + 1;
      // Con foto limpia (fondo blanco) se guarda SOLO esa: antes quedaban las dos y parecía una foto duplicada.
      // Sin foto limpia se guardan las fotos que subiste.
      if (res.image && room > 0) add.push(await upload(fromBase64(res.image.data, res.image.mime), alt, n++, alt));
      else for (const f of files) {
        if (add.length >= room) break;
        add.push(await upload(f, alt, n++, alt));
      }
      // La foto limpia queda como principal solo si todavía no había fotos; si ya había, va al final para no cambiar la tuya.
      images = images.length ? [...images, ...add] : add;

      summary = { filled, missing: res.product.missing, warnings: res.warnings, left: res.left };
      reset_files_only();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo analizar las fotos.', 'error');
    } finally {
      busy = false; step = '';
    }
  }
  function reset_files_only() {
    previews.forEach((u) => URL.revokeObjectURL(u));
    files = []; previews = [];
  }
</script>

<div class="card" style="margin-bottom:14px">
  <button type="button" class="btn ghost" aria-expanded={open} aria-controls="pa-body" onclick={() => (open = !open)}>
    <Icon name="plus" size={16} />Rellenar con fotos (IA)
  </button>

  {#if open}
    <div id="pa-body" style="margin-top:10px">
      <p class="small muted" style="margin:0 0 8px">Sube fotos del producto y de su etiqueta. La IA escribe nombre, descripción de venta y SEO, y completa lo que pueda leer; tú pones el código y lo que no se vea (talla, color, precio…). Revisa siempre los datos y la foto antes de guardar.</p>

      {#if previews.length}
        <div class="imgs">
          {#each previews as src, i (src)}
            <figure>
              <img {src} alt={`Foto ${i + 1} para analizar`} />
              <button type="button" class="x" aria-label={`Quitar foto ${i + 1}`} onclick={() => drop(i)} disabled={busy}><Icon name="close" size={14} /></button>
            </figure>
          {/each}
        </div>
      {/if}

      {#if files.length < MAX_PHOTOS}
        <button type="button" class="btn ghost" disabled={busy} onclick={() => input?.click()}>
          <Icon name="plus" size={16} />{files.length ? 'Otra foto' : 'Tomar o elegir fotos'}
        </button>
        <input bind:this={input} type="file" accept="image/*" capture="environment" multiple hidden onchange={(e) => { const t = e.currentTarget; pick(t.files); t.value = ''; }} />
        <span class="hint">Hasta {MAX_PHOTOS}. Mejor: una del producto completo y otra de la etiqueta, con buena luz.</span>
      {/if}

      <div class="field" style="margin-top:10px">
        <label for="pa-hint">¿Qué es? <span class="muted">(opcional)</span></label>
        <input id="pa-hint" type="text" maxlength="300" bind:value={hint} placeholder="Ej: camisa de niño, talla única" disabled={busy} />
      </div>
      <label class="switch"><input type="checkbox" bind:checked={clean} disabled={busy} />Foto principal con fondo blanco <span class="muted small">(según tu plan de IA)</span></label>
      <label class="switch"><input type="checkbox" bind:checked={overwrite} disabled={busy} />Reemplazar lo que ya escribí <span class="muted small">(nombre, descripción, SEO…; el código nunca se toca)</span></label>

      <div class="row" style="gap:8px;margin-top:10px">
        <button type="button" class="btn" disabled={busy || !files.length} onclick={analyze}>{busy ? 'Analizando…' : 'Analizar con IA'}</button>
      </div>
      {#if busy}<p class="small muted" role="status" aria-live="polite">{step}</p>{/if}

      {#if summary}
        <div role="status" aria-live="polite" style="margin-top:10px">
          <p style="margin:0 0 4px"><b>Listo. Revisa los datos antes de guardar.</b></p>
          {#if summary.filled.length}<p class="small" style="margin:0">Rellené: {summary.filled.join(', ')}.</p>{:else}<p class="small" style="margin:0">No cambié nada porque esos campos ya tenían texto. Marca «Reemplazar lo que ya escribí» si quieres que la IA los escriba de nuevo.</p>{/if}
          {#if summary.missing.length}<p class="small" style="margin:0"><b>Completa tú:</b> {summary.missing.join(', ')}.</p>{/if}
          {#each summary.warnings as w}<p class="small muted" style="margin:0">{w}</p>{/each}
          <p class="small muted" style="margin:4px 0 0">Te quedan {summary.left.scans} productos con IA este mes{summary.left.images ? ` y ${summary.left.images} fotos con fondo blanco` : ''}.</p>
        </div>
      {/if}
    </div>
  {/if}
</div>
