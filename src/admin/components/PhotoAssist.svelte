<script lang="ts">
/**
 * «Asistente IA del producto»: completa o mejora la ficha usando fotos nuevas, fotos ya cargadas
 * o la información ya escrita en el editor (título, descripción, indicación…).
 * Solo analiza las fotos e información para rellenar el formulario (sin editar ni duplicar imágenes).
 */
  import { onDestroy } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import { THUMB, compressToWebp, imageFileName, validateImageFile } from '../../lib/image.ts';
  import {
    MAX_PHOTOS, dedupeAddedImages, dedupeFiles, fileSignature, hasCurrentContext, mergeIntoDraft,
    type CurrentProductContext, type DraftPatch, type PhotoInput,
  } from '../../lib/ai/product-photo.ts';
  import { fileDigest, findUploaded, isDigestInUse, rememberDigest } from '../../lib/image-registry.ts';
  import { categories, notify, repo } from '../state.ts';
  import type { Img } from '../../types.ts';

  let {
    current,
    images = $bindable([]),
    onapply,
  }: {
    current: CurrentProductContext & {
      name: string;
      categoryId: string;
      price: number;
      options: { name: string; values: { label: string; hex?: string }[] }[];
      specs?: { label: string; value: string }[];
      seo?: { title?: string; description?: string };
    };
    images: Img[];
    onapply: (patch: DraftPatch, overwriteApplied: boolean) => void;
  } = $props();

  let open = $state(false);
  let files = $state<File[]>([]);
  let fileDigests = $state<string[]>([]);
  let previews = $state<string[]>([]);
  let over = $state(false);
  let hint = $state('');
  let overwrite = $state(false);
  let busy = $state(false);
  let step = $state('');
  let summary = $state<{
    filled: string[];
    missing: string[];
    warnings: string[];
    left: { scans: number };
  } | null>(null);
  let input: HTMLInputElement | undefined = $state();

  const hasTextContext = $derived(hasCurrentContext(current) || hint.trim().length > 0);
  const effectivePhotosCount = $derived(files.length > 0 ? files.length : Math.min(MAX_PHOTOS, images.length));
  const hasPhotos = $derived(effectivePhotosCount > 0);
  const canRun = $derived(!busy && (hasPhotos || hasTextContext));

  const detectedSources = $derived.by(() => {
    const items: string[] = [];
    if (current.name.trim()) items.push('nombre');
    if (current.subtitle?.trim()) items.push('subtítulo');
    if (current.description?.trim()) items.push('descripción');
    if (typeof current.price === 'number' && Number.isFinite(current.price) && current.price > 0) items.push('precio');
    if (current.options.some((o) => o.name.trim() || o.values.length > 0)) items.push('opciones');
    if (current.specs?.some((sp) => sp.label.trim() && sp.value.trim())) items.push('especificaciones');
    if (files.length > 0) items.push(`${files.length} ${files.length === 1 ? 'foto nueva' : 'fotos nuevas'}`);
    else if (images.length > 0) items.push(`${Math.min(MAX_PHOTOS, images.length)} ${images.length === 1 ? 'foto cargada' : 'fotos cargadas'}`);
    if (hint.trim()) items.push('indicación');
    return items;
  });

  const triggerSubtitle = $derived.by(() => {
    if (detectedSources.length === 0) return 'Sube fotos o escribe título y descripción para completar lo demás';
    return `Listo para completar con ${detectedSources.slice(0, 3).join(' · ')}${detectedSources.length > 3 ? ` +${detectedSources.length - 3}` : ''}`;
  });

  onDestroy(() => {
    previews.forEach((u) => URL.revokeObjectURL(u));
  });

  async function pick(list: FileList | File[] | null) {
    if (!list) return;
    const valid: File[] = [];
    for (const f of [...list]) {
      const problem = validateImageFile(f);
      if (problem) {
        notify(problem, 'error');
        continue;
      }
      valid.push(f);
    }
    if (!valid.length) return;

    const existingDigests = new Set(fileDigests);
    const { next: bySig, skippedDuplicates: sigDups } = dedupeFiles(files, valid, valid.length + files.length);
    const sigNewFiles = bySig.slice(files.length);

    let dupCount = sigDups;
    const acceptedFiles: File[] = [];
    const acceptedDigests: string[] = [];
    let truncated = false;

    for (const f of sigNewFiles) {
      if (files.length + acceptedFiles.length >= MAX_PHOTOS) {
        truncated = true;
        break;
      }
      const digest = await fileDigest(f);
      if (existingDigests.has(digest)) {
        dupCount += 1;
        continue;
      }
      existingDigests.add(digest);
      acceptedFiles.push(f);
      acceptedDigests.push(digest);
    }

    if (dupCount > 0) notify('Se omitieron fotos duplicadas que ya estaban listas para analizar.');
    if (truncated) notify(`Máximo ${MAX_PHOTOS} fotos para analizar.`, 'error');
    if (acceptedFiles.length) {
      files = [...files, ...acceptedFiles];
      fileDigests = [...fileDigests, ...acceptedDigests];
      previews = [...previews, ...acceptedFiles.map((f) => URL.createObjectURL(f))];
    }
  }

  function drop(i: number) {
    URL.revokeObjectURL(previews[i]!);
    files = files.filter((_, k) => k !== i);
    fileDigests = fileDigests.filter((_, k) => k !== i);
    previews = previews.filter((_, k) => k !== i);
  }

  function clearNewFiles() {
    previews.forEach((u) => URL.revokeObjectURL(u));
    files = [];
    fileDigests = [];
    previews = [];
  }

  const toBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
      r.onerror = () => reject(new Error('No se pudo leer la foto.'));
      r.readAsDataURL(blob);
    });

  async function compressAsPhotoInput(blob: Blob): Promise<PhotoInput> {
    return { mime: 'image/webp', data: await toBase64(await compressToWebp(blob, 1280, 0.8, 1_200_000)) };
  }

  async function readExistingImagesForAi(list: Img[]): Promise<PhotoInput[]> {
    const out: PhotoInput[] = [];
    for (const item of list.slice(0, MAX_PHOTOS)) {
      try {
        const res = await fetch(item.src);
        if (!res.ok) continue;
        const blob = await res.blob();
        out.push(await compressAsPhotoInput(blob));
      } catch {
        /* Si una URL externa bloquea lectura en navegador, continuamos con los datos de texto */
      }
    }
    return out;
  }

  /** Sube una foto (WebP + miniatura) y devuelve el objeto Img listo para el borrador. */
  async function upload(blob: Blob, name: string, n: number, alt: string): Promise<Img> {
    const webp = await compressToWebp(blob);
    const fileName = imageFileName(name || 'producto', n);
    const img: Img = { src: await $repo!.uploadImage(webp, fileName, 'product'), alt };
    try {
      img.thumb = await $repo!.uploadImage(
        await compressToWebp(blob, THUMB.max, THUMB.quality, THUMB.maxBytes),
        fileName.replace(/(\.webp)$/, '-thumb$1'),
        'product',
      );
    } catch {
      /* sin miniatura */
    }
    return img;
  }

  async function analyze() {
    if (!canRun) return;
    busy = true;
    summary = null;
    try {
      let photos: PhotoInput[] = [];
      let filesToUpload: File[] = [];
      const newFilesSnapshot = [...files];
      if (newFilesSnapshot.length > 0) {
        step = 'Preparando fotos…';
        const compressed = await Promise.all(newFilesSnapshot.map((f) => compressAsPhotoInput(f)));
        const seenData = new Set<string>();
        compressed.forEach((p, idx) => {
          if (seenData.has(p.data)) return;
          seenData.add(p.data);
          photos.push(p);
          const f = newFilesSnapshot[idx];
          if (f) filesToUpload.push(f);
        });
      } else if (images.length > 0) {
        step = 'Leyendo fotos cargadas…';
        photos = await readExistingImagesForAi(images);
      }

      step = photos.length > 0
        ? 'Analizando fotos y datos del producto…'
        : 'Completando ficha con la información escrita…';

      const currentContext: CurrentProductContext = {
        ...(current.name.trim() ? { name: current.name.trim() } : {}),
        ...(current.subtitle?.trim() ? { subtitle: current.subtitle.trim() } : {}),
        ...(current.description?.trim() ? { description: current.description.trim() } : {}),
        ...(current.categoryId ? { categoryId: current.categoryId } : {}),
        ...(current.categoryName ? { categoryName: current.categoryName } : {}),
        ...(Number.isFinite(current.price) && current.price > 0 ? { price: current.price } : {}),
        ...(typeof current.compareAtPrice === 'number' && current.compareAtPrice > 0 ? { compareAtPrice: current.compareAtPrice } : {}),
        ...(current.options.length ? { options: current.options.map((o) => ({ name: o.name, values: o.values.map((v) => v.label) })) } : {}),
        ...(current.specs?.length ? { specs: current.specs } : {}),
        ...(current.seo?.title?.trim() ? { seoTitle: current.seo.title.trim() } : {}),
        ...(current.seo?.description?.trim() ? { seoDescription: current.seo.description.trim() } : {}),
      };

      const res = await $repo!.aiProductFromPhotos({
        photos,
        hint: hint.trim(),
        overwrite,
        categories: $categories.map((c) => ({ id: c.id, name: c.name })),
        current: currentContext,
      });

      const { patch, filled } = mergeIntoDraft(current, res.product, overwrite);
      onapply(patch, overwrite);

      const alt = res.product.imageAlt || patch.name || current.name || res.product.name;
      const room = Math.max(0, 6 - images.length);
      if (filesToUpload.length > 0 && room > 0) {
        step = 'Guardando fotos optimizadas…';
        const added: Img[] = [];
        let n = images.length + 1;
        for (const f of filesToUpload) {
          if (added.length >= room) break;
          const digest = await fileDigest(f);
          // Misma foto que ya está en el producto (subida antes por «Añadir fotos» o por esta IA): no se sube otra vez.
          if (isDigestInUse(digest, [...images, ...added])) continue;
          // Si esta foto ya estuvo en el bucket (producto no guardado, otra sesión…), se reutiliza su URL: no se sube de nuevo.
          const prev = findUploaded(digest);
          const img: Img = prev ? { src: prev.src, alt, ...(prev.thumb ? { thumb: prev.thumb } : {}) } : await upload(f, alt, n++, alt);
          rememberDigest(img.src, digest, img.thumb);
          added.push(img);
        }
        const uniqueAdded = dedupeAddedImages(images, added);
        if (uniqueAdded.length) images = images.length ? [...images, ...uniqueAdded] : uniqueAdded;
      }

      summary = {
        filled,
        missing: res.product.missing,
        warnings: res.warnings,
        left: res.left,
      };
      clearNewFiles();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo completar el producto con IA.', 'error');
    } finally {
      busy = false;
      step = '';
    }
  }
</script>

<section class="pa-shell" aria-label="Asistente IA de producto">
  <button
    type="button"
    class="pa-trigger"
    aria-expanded={open}
    aria-controls="pa-body"
    onclick={() => (open = !open)}
  >
    <span class="pa-trigger-icon" aria-hidden="true">
      <Icon name="sparkles" size={18} />
    </span>
    <span class="pa-trigger-copy">
      <span class="pa-trigger-title">Asistente IA del producto</span>
      <span class="pa-trigger-sub">{triggerSubtitle}</span>
    </span>
    <span class="pa-chevron" class:is-open={open} aria-hidden="true">
      <Icon name="down" size={16} />
    </span>
  </button>

  {#if open}
    <div id="pa-body" class="pa-body">
      <div class="pa-context">
        <span class="pa-context-label">Base actual</span>
        {#if detectedSources.length}
          <span class="pa-context-items">{detectedSources.join(' · ')}</span>
        {:else}
          <span class="pa-context-empty">Aún sin datos: sube fotos o escribe título, descripción o una indicación.</span>
        {/if}
      </div>

      {#if previews.length === 0 && images.length > 0}
        <div class="pa-existing">
          <div class="pa-existing-thumbs">
            {#each images.slice(0, MAX_PHOTOS) as img, i (`${i}:${img.src}`)}
              <img src={img.thumb || img.src} alt={img.alt || `Foto cargada ${i + 1}`} />
            {/each}
          </div>
          <span class="hint">La IA analizará las fotos ya cargadas en la ficha (sin duplicarlas).</span>
        </div>
      {/if}

      <div class="pa-section">
        <div class="pa-section-head">
          <span class="label">Fotos para analizar <span class="muted">(opcional)</span></span>
          <span class="hint pa-num">{files.length}/{MAX_PHOTOS}</span>
        </div>

        {#if previews.length > 0}
          <div class="imgs pa-previews">
            {#each previews as src, i (`${i}:${src}`)}
              <figure>
                <img {src} alt={`Foto ${i + 1} para analizar`} />
                <button
                  type="button"
                  class="x"
                  aria-label={`Quitar foto ${i + 1}`}
                  onclick={() => drop(i)}
                  disabled={busy}
                >
                  <Icon name="close" size={14} />
                </button>
                {#if i === 0}<span class="pa-img-tag">Principal</span>{/if}
              </figure>
            {/each}
          </div>
        {/if}

        {#if files.length < MAX_PHOTOS}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="drop pa-drop"
            class:over
            ondragover={(e) => { e.preventDefault(); over = true; }}
            ondragleave={() => (over = false)}
            ondrop={(e) => {
              e.preventDefault();
              over = false;
              if (e.dataTransfer?.files) void pick([...e.dataTransfer.files]);
            }}
          >
            <button type="button" class="btn ghost sm" disabled={busy} onclick={() => input?.click()}>
              <Icon name="plus" size={16} />{files.length ? 'Añadir otra foto' : 'Subir o tomar fotos'}
            </button>
            <span class="hint">Opcional · arrastra hasta {MAX_PHOTOS} fotos o usa lo que ya escribiste.</span>
            <input
              bind:this={input}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              hidden
              onchange={(e) => {
                const t = e.currentTarget;
                const picked = t.files ? [...t.files] : [];
                t.value = '';
                void pick(picked);
              }}
            />
          </div>
        {/if}
      </div>

      <div class="field pa-hint-field">
        <label for="pa-hint">Qué quieres completar o mejorar <span class="muted">(opcional)</span></label>
        <input
          id="pa-hint"
          type="text"
          maxlength="300"
          bind:value={hint}
          placeholder={current.name.trim()
            ? 'Ej: colores disponibles, material impermeable'
            : 'Ej: camisa de lino beige, corte regular'}
          disabled={busy}
        />
      </div>

      <div class="pa-controls">
        <div class="pa-mode-block">
          <span class="label">Alcance de edición</span>
          <div class="pa-seg" role="group" aria-label="Alcance de edición">
            <button
              type="button"
              class="pa-seg-btn"
              aria-pressed={!overwrite}
              disabled={busy}
              onclick={() => (overwrite = false)}
            >
              Solo campos vacíos
            </button>
            <button
              type="button"
              class="pa-seg-btn"
              aria-pressed={overwrite}
              disabled={busy}
              onclick={() => (overwrite = true)}
            >
              Mejorar y reescribir
            </button>
          </div>
        </div>
      </div>

      <div class="pa-actions">
        <button type="button" class="btn pa-submit" disabled={!canRun} onclick={analyze}>
          <Icon name="sparkles" size={16} />
          {#if busy}
            {step || 'Procesando…'}
          {:else if hasPhotos}
            {overwrite ? 'Analizar y reescribir ficha' : 'Analizar y completar con IA'}
          {:else}
            {overwrite ? 'Mejorar ficha con IA' : 'Completar ficha con IA'}
          {/if}
        </button>
      </div>

      {#if summary}
        <div class="pa-result" role="status" aria-live="polite">
          <div class="pa-result-head">
            <strong>Ficha actualizada · revisa antes de guardar</strong>
          </div>
          {#if summary.filled.length}
            <p class="small pa-result-line">
              <b>Completado:</b> {summary.filled.join(', ')}.
            </p>
          {:else}
            <p class="small pa-result-line">
              No se modificaron campos porque ya tenían contenido. Cambia a «Mejorar y reescribir» si quieres actualizarlos.
            </p>
          {/if}
          {#if summary.missing.length}
            <p class="small pa-result-line">
              <b>Completa tú:</b> {summary.missing.join(', ')}.
            </p>
          {/if}
          {#each summary.warnings as w}
            <p class="small muted pa-result-warn">{w}</p>
          {/each}
          {#if summary.left.scans < 100000}
            <p class="small muted pa-result-quota">
              Cupo restante del mes: {summary.left.scans} análisis.
            </p>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</section>
