<script lang="ts">
  /** Biblioteca de iconos SVG de la plataforma. Solo el super admin sube y borra; las tiendas los eligen. */
  import { onMount } from 'svelte';
  import Icon from '../../../components/Icon.svelte';
  import ConfirmDialog from '../../components/ConfirmDialog.svelte';
  import { icons, loadIcons, removeIcon, uploadIcons } from '../state.ts';

  let busy = $state(false);
  let over = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let deleteTarget = $state<{ slug: string; name: string } | null>(null);

  onMount(() => void loadIcons());

  async function add(files: FileList | File[] | null) {
    if (!files || !files.length || busy) return;
    busy = true;
    try { await uploadIcons([...files]); } finally { busy = false; if (input) input.value = ''; }
  }
  async function confirmDelete() {
    if (!deleteTarget) return;
    const { slug } = deleteTarget;
    deleteTarget = null;
    await removeIcon(slug);
  }
</script>

<section aria-labelledby="icons-h">
  <h2 id="icons-h" style="margin:0 0 6px">Iconos SVG</h2>
  <p class="muted" style="margin:0 0 12px">Sube iconos para que las tiendas los elijan en categorías, ventajas y redes sociales. Máximo 20 KB cada uno. Se limpian solos: se quitan scripts, estilos y enlaces. Los de una sola tinta toman el color de la tienda.</p>

  <div
    class="card" role="group" aria-label="Subir iconos"
    style="border-style:dashed;text-align:center;{over ? 'outline:2px solid var(--a-accent)' : ''}"
    ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)}
    ondrop={(e) => { e.preventDefault(); over = false; void add(e.dataTransfer?.files ?? null); }}
  >
    <input bind:this={input} type="file" accept=".svg,image/svg+xml" multiple hidden onchange={(e) => add(e.currentTarget.files)} />
    <button type="button" class="btn" disabled={busy} onclick={() => input?.click()}>{busy ? 'Subiendo…' : 'Elegir archivos .svg'}</button>
    <p class="small muted" style="margin:8px 0 0">o arrástralos aquí. El nombre del archivo será el nombre del icono (mismo nombre = lo reemplaza).</p>
  </div>

  <h3 style="margin:16px 0 8px">Biblioteca · {$icons.length}</h3>
  {#if $icons.length === 0}
    <p class="muted">Todavía no hay iconos.</p>
  {:else}
    <ul style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;list-style:none;padding:0;margin:0">
      {#each $icons as ic (ic.slug)}
        <li class="card" style="padding:10px;text-align:center">
          <div style="display:grid;place-items:center;height:48px"><Icon name="grid" svg={ic.svg} size={32} /></div>
          <p class="small" style="margin:6px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title={ic.name}>{ic.name}</p>
          <button type="button" class="btn ghost sm" aria-label={`Borrar ${ic.name}`} onclick={() => (deleteTarget = { slug: ic.slug, name: ic.name })}><Icon name="trash" size={16} />Borrar</button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Borrar icono"
  message={deleteTarget ? `¿Borrar el icono «${deleteTarget.name}»? Las tiendas que lo usan mostrarán el icono por defecto.` : ''}
  confirmLabel="Borrar"
  danger
  onconfirm={confirmDelete}
  oncancel={() => (deleteTarget = null)}
/>
