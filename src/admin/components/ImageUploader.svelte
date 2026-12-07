<script lang="ts">
  /** Sube imágenes: las reduce y convierte a WebP en el navegador, y las sube de una en una. */
  import type { Img } from '../../types.ts';
  import { THUMB, compressToWebp, imageFileName, validateImageFile } from '../../lib/image.ts';
  import { notify, repo } from '../state.ts';
  import Icon from '../../components/Icon.svelte';

  let { images = $bindable([]), max = 6, altBase = '', kind = 'product' }: { images: Img[]; max?: number; altBase?: string; kind?: 'product' | 'brand' } = $props();
  let busy = $state(0);
  let over = $state(false);
  let input: HTMLInputElement | undefined = $state();

  // Firma de los archivos recién recibidos: si el navegador entrega el mismo archivo dos veces (doble evento), se ignora el repetido.
  const recent = new Map<string, number>();
  const sig = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

  async function add(files: FileList | File[]) {
    const now = Date.now();
    for (const [k, t] of recent) if (now - t > 4000) recent.delete(k);
    const fresh = [...files].filter((f) => {
      const k = sig(f);
      if (recent.has(k)) return false;
      recent.set(k, now);
      return true;
    });
    const list = fresh.slice(0, Math.max(0, max - images.length));
    for (const file of list) {
      const problem = validateImageFile(file);
      if (problem) { notify(problem, 'error'); continue; }
      busy += 1;
      try {
        const blob = await compressToWebp(file);
        // El archivo se renombra con el título del producto (camiseta-basica-2.webp): ayuda al buscador de imágenes.
        const fileName = imageFileName(altBase || file.name.replace(/\.[^.]+$/, ''), images.length + 1);
        const url = await $repo!.uploadImage(blob, fileName, kind);
        const img: Img = { src: url, alt: altBase };
        if (kind === 'product') {
          // Miniatura aparte: las cards y el carrito cargan ~100 KB en vez de la foto completa.
          try {
            const small = await compressToWebp(file, THUMB.max, THUMB.quality, THUMB.maxBytes);
            img.thumb = await $repo!.uploadImage(small, fileName.replace(/(\.webp)$/, '-thumb$1'), kind);
          } catch { /* sin miniatura: se usa la foto completa */ }
        }
        // Misma imagen ya presente (misma dirección): no se agrega otra vez.
        if (!images.some((x) => x.src === img.src)) images = [...images, img];
      } catch (e) {
        notify(e instanceof Error ? e.message : 'No se pudo subir la imagen.', 'error');
      } finally {
        busy -= 1;
      }
    }
  }
  const remove = (i: number) => (images = images.filter((_, k) => k !== i));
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
    ondrop={(e) => { e.preventDefault(); over = false; if (e.dataTransfer) void add(e.dataTransfer.files); }}>
    <button type="button" class="btn ghost" onclick={() => input?.click()} disabled={busy > 0}>
      <Icon name="plus" size={18} />{busy > 0 ? 'Subiendo…' : 'Añadir fotos'}
    </button>
    <span class="hint">o arrástralas aquí · se optimizan solas (WebP)</span>
    <input bind:this={input} type="file" accept="image/*" multiple hidden onchange={(e) => { const t = e.currentTarget; void add(t.files ?? []); t.value = ''; }} />
  </div>
{/if}
