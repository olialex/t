<script lang="ts">
  /** Biblioteca de fuentes de la plataforma. Solo el super admin carga y borra; cada tienda elige máx. 2 (títulos y texto). */
  import { onMount } from 'svelte';
  import type { FontCategory } from '../../../types.ts';
  import { FONT_CATEGORY_LABEL, buildFontFaceCss, safeFontUrl } from '../../../lib/fonts.ts';
  import Icon from '../../../components/Icon.svelte';
  import ConfirmDialog from '../../components/ConfirmDialog.svelte';
  import { addGoogleFont, fonts, loadFonts, removeFont, uploadFontFiles } from '../state.ts';

  let busy = $state(false);
  let over = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let googleName = $state('');
  let googleCat = $state<FontCategory>('sans');
  let uploadCat = $state<FontCategory>('sans');
  let deleteTarget = $state<{ id: string; name: string } | null>(null);

  onMount(() => void loadFonts());

  const googleLinks = $derived($fonts.filter((f) => f.source === 'google').map((f) => safeFontUrl(f.url)).filter((u): u is string => !!u));
  const faceCss = $derived(buildFontFaceCss($fonts));

  async function handleFiles(files: FileList | File[] | null) {
    if (!files || !files.length || busy) return;
    busy = true;
    try {
      await uploadFontFiles([...files], uploadCat);
    } finally {
      busy = false;
      if (fileInput) fileInput.value = '';
    }
  }

  async function handleGoogleAdd(e: Event) {
    e.preventDefault();
    if (!googleName.trim() || busy) return;
    busy = true;
    try {
      const ok = await addGoogleFont(googleName, googleCat);
      if (ok) googleName = '';
    } finally {
      busy = false;
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    deleteTarget = null;
    await removeFont(id);
  }
</script>

<svelte:head>
  {#each googleLinks as href (href)}
    <link rel="stylesheet" {href} />
  {/each}
  {#if faceCss}
    {@html `<style id="super-fonts-preview">${faceCss}</style>`}
  {/if}
</svelte:head>

<section aria-labelledby="fonts-h">
  <h2 id="fonts-h" style="margin:0 0 6px">Fuentes tipográficas</h2>
  <p class="muted" style="margin:0 0 14px">
    Carga aquí las fuentes disponibles para todas las tiendas. Cada comercio podrá elegir como máximo <b>2 fuentes por página</b>: una para títulos y otra para el texto normal.
  </p>

  <div class="cols2" style="margin-bottom:16px">
    <form class="card" onsubmit={handleGoogleAdd}>
      <h3 style="margin:0 0 8px">Añadir por nombre (Google Fonts)</h3>
      <div class="field">
        <label for="gf-name">Nombre exacto de la fuente</label>
        <input id="gf-name" type="text" bind:value={googleName} placeholder="Ej: Montserrat, Syne, Cormorant Garamond" />
      </div>
      <div class="field">
        <label for="gf-cat">Tipo</label>
        <select id="gf-cat" bind:value={googleCat}>
          <option value="sans">Sans-serif (limpia)</option>
          <option value="serif">Serif (editorial)</option>
          <option value="display">Display / Titulares</option>
          <option value="mono">Monoespaciada</option>
        </select>
      </div>
      <button type="submit" class="btn" disabled={busy || !googleName.trim()}>Añadir fuente</button>
    </form>

    <div
      class="card"
      role="group"
      aria-label="Subir archivo de fuente"
      style="border-style:dashed;display:grid;align-content:center;gap:10px;{over ? 'outline:2px solid var(--a-accent)' : ''}"
      ondragover={(e) => { e.preventDefault(); over = true; }}
      ondragleave={() => (over = false)}
      ondrop={(e) => { e.preventDefault(); over = false; void handleFiles(e.dataTransfer?.files ?? null); }}
    >
      <h3 style="margin:0">Subir archivo de fuente</h3>
      <div class="field" style="margin-bottom:4px">
        <label for="uf-cat">Tipo para archivos subidos</label>
        <select id="uf-cat" bind:value={uploadCat}>
          <option value="sans">Sans-serif</option>
          <option value="serif">Serif</option>
          <option value="display">Display / Titulares</option>
          <option value="mono">Monoespaciada</option>
        </select>
      </div>
      <input
        bind:this={fileInput}
        type="file"
        accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
        multiple
        hidden
        onchange={(e) => handleFiles(e.currentTarget.files)}
      />
      <button type="button" class="btn" disabled={busy} onclick={() => fileInput?.click()}>
        {busy ? 'Cargando…' : 'Elegir .woff2 / .ttf / .otf'}
      </button>
      <p class="small muted" style="margin:0">Máximo 2 MB por archivo. Se verifica la firma real del archivo antes de guardarlo.</p>
    </div>
  </div>

  <h3 style="margin:16px 0 8px">Biblioteca · {$fonts.length}</h3>
  {#if $fonts.length === 0}
    <p class="muted">Todavía no hay fuentes cargadas.</p>
  {:else}
    <ul style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;list-style:none;padding:0;margin:0">
      {#each $fonts as f (f.id)}
        <li class="card" style="display:grid;gap:8px;margin-top:0">
          <div class="row between" style="align-items:flex-start">
            <div style="min-width:0">
              <strong style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{f.name}</strong>
              <span class="small muted">{FONT_CATEGORY_LABEL[f.category]} · {f.source === 'file' ? 'Archivo' : 'Google'}</span>
            </div>
            <button
              type="button"
              class="btn ghost sm icon"
              aria-label={`Borrar fuente ${f.name}`}
              onclick={() => (deleteTarget = { id: f.id, name: f.name })}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
          <p
            style={`margin:0;padding:8px 10px;border-radius:8px;background:var(--a-bg);font-family:"${f.family}",system-ui,sans-serif;font-size:1.15rem;line-height:1.25`}
          >
            Abc 123 · Estilo limpio
          </p>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Borrar fuente"
  message={deleteTarget ? `¿Borrar la fuente «${deleteTarget.name}»? Las tiendas que la usaban volverán a la fuente del sistema.` : ''}
  confirmLabel="Borrar"
  danger
  onconfirm={confirmDelete}
  oncancel={() => (deleteTarget = null)}
/>
