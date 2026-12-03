<script lang="ts">
  /**
   * Campos de SEO de UNA página (producto, inicio, catálogo…): título, descripción e imagen para compartir,
   * con vista previa de Google y WhatsApp y, en plan premium, el botón del asistente.
   * Si el comerciante deja un campo vacío, se usa el texto automático (el «sugerido» que se ve en gris).
   */
  import type { Img, SeoMeta } from '../../types.ts';
  import { DESCRIPTION_MAX, TITLE_MAX } from '../../lib/seo.ts';
  import { SHARE_IMAGE, compressToShareJpeg, imageFileName, validateImageFile } from '../../lib/image.ts';
  import { notify, repo } from '../state.ts';
  import SeoPreview from './SeoPreview.svelte';

  let {
    value,
    onchange,
    idBase,
    fallbackTitle,
    fallbackDescription,
    fallbackImage,
    host,
    siteName,
    fileBase,
    canSuggest = false,
    suggest,
  }: {
    value: SeoMeta;
    onchange: (next: SeoMeta) => void;
    /** Para que los id de cada grupo no se repitan en la página. */
    idBase: string;
    fallbackTitle: string;
    fallbackDescription: string;
    fallbackImage?: Img;
    host: string;
    siteName: string;
    /** Base del nombre del archivo de la imagen de compartir (ej. el nombre del producto). */
    fileBase: string;
    /** Plan premium: muestra el botón del asistente. */
    canSuggest?: boolean;
    suggest?: () => Promise<{ title: string; description: string }>;
  } = $props();

  let busy = $state(false);
  let working = $state(false);
  let input: HTMLInputElement | undefined = $state();

  const title = $derived(value.title ?? '');
  const description = $derived(value.description ?? '');
  const shownTitle = $derived(title.trim() || fallbackTitle);
  const shownDescription = $derived(description.trim() || fallbackDescription);
  const shownImage = $derived(value.image ?? fallbackImage);

  const patch = (p: Partial<SeoMeta>) => onchange({ ...value, ...p });

  async function generate() {
    if (!suggest) return;
    working = true;
    try {
      const s = await suggest();
      onchange({ ...value, title: s.title, description: s.description });
      notify('Listo: revisa el texto y cámbialo si quieres.', 'ok');
    } catch {
      notify('No se pudo generar el texto. Escríbelo a mano.', 'error');
    } finally {
      working = false;
    }
  }

  async function pickImage(file: File | undefined) {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) return notify(problem, 'error');
    busy = true;
    try {
      const blob = await compressToShareJpeg(file);
      const src = await $repo!.uploadImage(blob, imageFileName(`compartir ${fileBase}`, 1, 'jpg'), 'brand');
      patch({ image: { src, alt: shownTitle } });
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo subir la imagen.', 'error');
    } finally {
      busy = false;
    }
  }
</script>

<div class="seo-fields">
  {#if canSuggest && suggest}
    <button type="button" class="btn ghost sm" onclick={generate} disabled={working}>{working ? 'Escribiendo…' : '✨ Escribir con el asistente'}</button>
  {:else if suggest}
    <p class="small muted" style="margin:0">Con el plan Premium el asistente escribe esto por ti. Mientras tanto, déjalo vacío y se usará un texto automático.</p>
  {/if}

  <div class="field">
    <label for={`${idBase}-t`}>Título en Google y redes</label>
    <input id={`${idBase}-t`} type="text" value={title} placeholder={fallbackTitle} oninput={(e) => patch({ title: e.currentTarget.value })} aria-describedby={`${idBase}-tc`} />
    <span id={`${idBase}-tc`} class="hint" class:warn={shownTitle.length > TITLE_MAX}>{shownTitle.length}/{TITLE_MAX} · {title.trim() ? 'Si pasa de ' + TITLE_MAX + ' letras Google lo corta.' : 'Texto automático (puedes cambiarlo).'}</span>
  </div>

  <div class="field">
    <label for={`${idBase}-d`}>Descripción</label>
    <textarea id={`${idBase}-d`} value={description} placeholder={fallbackDescription} oninput={(e) => patch({ description: e.currentTarget.value })} aria-describedby={`${idBase}-dc`}></textarea>
    <span id={`${idBase}-dc`} class="hint" class:warn={shownDescription.length > DESCRIPTION_MAX}>{shownDescription.length}/{DESCRIPTION_MAX} · {description.trim() ? 'Cuéntale al cliente por qué debe entrar.' : 'Texto automático (puedes cambiarlo).'}</span>
  </div>

  <div class="field">
    <span class="label" id={`${idBase}-il`}>Imagen al compartir</span>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <button type="button" class="btn ghost sm" onclick={() => input?.click()} disabled={busy} aria-describedby={`${idBase}-il`}>{busy ? 'Subiendo…' : value.image ? 'Cambiar imagen' : 'Subir imagen'}</button>
      {#if value.image}<button type="button" class="btn ghost sm" onclick={() => patch({ image: undefined })}>Quitar</button>{/if}
    </div>
    <span class="hint">Se ajusta sola a {SHARE_IMAGE.width}×{SHARE_IMAGE.height} y pesa menos de 300 KB. Si no subes una, se usa la primera foto.</span>
    <input bind:this={input} type="file" accept="image/*" hidden onchange={(e) => { const t = e.currentTarget; void pickImage(t.files?.[0]); t.value = ''; }} />
  </div>

  <SeoPreview title={shownTitle} description={shownDescription} image={shownImage} {host} {siteName} />
</div>
