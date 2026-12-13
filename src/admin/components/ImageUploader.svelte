<script lang="ts">
  /** Sube imágenes: deduplica archivos repetidos, convierte a WebP en el navegador y sube de una en una. */
  import type { Img } from '../../types.ts';
  import { THUMB, compressToWebp, imageFileName, validateImageFile } from '../../lib/image.ts';
  import { dedupeAddedImages } from '../../lib/ai/product-photo.ts';
  import { claimFile, releaseFile, fileDigest, findUploaded, isDigestInUse, rememberDigest } from '../../lib/image-registry.ts';
  import { notify, repo } from '../state.ts';
  import Icon from '../../components/Icon.svelte';

  let { images = $bindable([]), max = 6, altBase = '', kind = 'product' }: { images: Img[]; max?: number; altBase?: string; kind?: 'product' | 'brand' } = $props();
  let busy = $state(0);
  let over = $state(false);
  let input: HTMLInputElement | undefined = $state();
  const inFlight = new Set<string>();

  // Firma de los archivos recién recibidos: si el navegador entrega el mismo archivo dos veces (doble evento), se ignora el repetido.
  const recent = new Map<string, number>();
  const sig = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

  async function add(files: FileList | File[]) {
    const seenBatch = new Set<string>();
    const queue: { file: File; sig: string }[] = [];
    let skippedDup = 0;

    for (const file of [...files]) {
      const problem = validateImageFile(file);
      if (problem) {
        notify(problem, 'error');
        continue;
      }
      // Reserva inmediata: si el mismo archivo llega dos veces a la vez, solo pasa el primero.
      if (!claimFile(file)) { skippedDup += 1; continue; }
      const sig = await fileDigest(file);
      if (seenBatch.has(sig) || inFlight.has(sig) || isDigestInUse(sig, images)) {
        skippedDup += 1;
        continue;
      }
      seenBatch.add(sig);
      queue.push({ file, sig });
    }

    if (skippedDup > 0) notify('Se omitieron imágenes duplicadas en la subida.');
    const available = Math.max(0, max - images.length - inFlight.size);
    const list = queue.slice(0, available);
    if (queue.length > available) notify(`Máximo ${max} imágenes por producto.`, 'error');

    for (const { file, sig } of list) {
      inFlight.add(sig);
      busy += 1;
      try {
        const prev = kind === 'product' ? findUploaded(sig) : undefined;
        if (prev) {
          // Ya está en el bucket (la subió el asistente IA u otra sesión): se reutiliza, no se sube de nuevo.
          const again: Img = { src: prev.src, alt: altBase, ...(prev.thumb ? { thumb: prev.thumb } : {}) };
          const unique = dedupeAddedImages(images, [again]);
          if (unique.length) images = [...images, ...unique];
          continue;
        }
        const blob = await compressToWebp(file);
        const fileName = imageFileName(altBase || file.name.replace(/\.[^.]+$/, ''), images.length + 1);
        const url = await $repo!.uploadImage(blob, fileName, kind);
        const img: Img = { src: url, alt: altBase };
        if (kind === 'product') {
          try {
            const small = await compressToWebp(file, THUMB.max, THUMB.quality, THUMB.maxBytes);
            img.thumb = await $repo!.uploadImage(small, fileName.replace(/(\.webp)$/, '-thumb$1'), kind);
          } catch {
            /* sin miniatura: se usa la foto completa */
          }
        }
        rememberDigest(img.src, sig, img.thumb);
        const unique = isDigestInUse(sig, images) ? [] : dedupeAddedImages(images, [img]);
        if (unique.length) images = [...images, ...unique];
      } catch (e) {
        notify(e instanceof Error ? e.message : 'No se pudo subir la imagen.', 'error');
      } finally {
        inFlight.delete(sig);
        releaseFile(file);
        busy -= 1;
      }
    }
  }
  function remove(i: number) {
    images = images.filter((_, k) => k !== i);
  }
  const makeFirst = (i: number) => (images = [images[i]!, ...images.filter((_, k) => k !== i)]);
</script>

{#if images.length}
  <div class="imgs">
    {#each images as img, i (`${i}:${img.src}`)}
      <figure>
        <img src={img.src} alt={img.alt || `Imagen ${i + 1}`} />
        <button type="button" class="x" aria-label={`Quitar imagen ${i + 1}`} onclick={() => remove(i)}><Icon name="close" size={14} /></button>
        {#if i > 0}<button type="button" class="btn ghost sm" style="margin-top:4px;width:100%" onclick={() => makeFirst(i)}>Principal</button>{:else}<span class="chip accent" style="margin-top:4px">Principal</span>{/if}
      </figure>
    {/each}
  </div>
{/if}

{#if images.length < max}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="drop" class:over ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)}
    ondrop={(e) => { e.preventDefault(); over = false; if (e.dataTransfer?.files) void add([...e.dataTransfer.files]); }}>
    <button type="button" class="btn ghost" onclick={() => input?.click()} disabled={busy > 0}>
      <Icon name="plus" size={18} />{busy > 0 ? 'Subiendo…' : 'Añadir fotos'}
    </button>
    <span class="hint">o arrástralas aquí · se optimizan solas (WebP)</span>
    <input bind:this={input} type="file" accept="image/*" multiple hidden onchange={(e) => { const t = e.currentTarget; const picked = t.files ? [...t.files] : []; t.value = ''; void add(picked); }} />
  </div>
{/if}
