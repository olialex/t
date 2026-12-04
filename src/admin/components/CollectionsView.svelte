<script lang="ts">
  /** Colecciones: crear, renombrar, elegir sus productos y borrar. Se guardan al pulsar «Guardar». */
  import Icon from '../../components/Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { collections, notify, products, repo } from '../state.ts';
  import type { Collection } from '../../types.ts';

  let editing = $state<{ id?: string; title: string; productIds: string[] } | null>(null);
  let deleteTarget = $state<Collection | null>(null);
  let q = $state('');
  let busy = $state(false);

  const list = $derived(
    $products.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200),
  );
  const nameOf = (id: string) => $products.find((p) => p.id === id)?.name ?? '(producto borrado)';

  function start(c?: Collection) {
    q = '';
    editing = c ? { id: c.id, title: c.title, productIds: [...c.productIds] } : { title: '', productIds: [] };
  }
  function toggle(id: string) {
    if (!editing) return;
    editing.productIds = editing.productIds.includes(id) ? editing.productIds.filter((x) => x !== id) : [...editing.productIds, id];
  }
  async function save() {
    if (!editing || busy) return;
    busy = true;
    try {
      const saved = await $repo!.saveCollection({ id: editing.id, title: editing.title, productIds: editing.productIds });
      collections.update((l) => (l.some((c) => c.id === saved.id) ? l.map((c) => (c.id === saved.id ? saved : c)) : [...l, saved]));
      notify('Colección guardada.');
      editing = null;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo guardar.', 'error');
    } finally {
      busy = false;
    }
  }
  async function confirmRemove() {
    const c = deleteTarget;
    if (!c) return;
    try {
      await $repo!.deleteCollection(c.id);
      collections.update((l) => l.filter((x) => x.id !== c.id));
      notify('Colección borrada.');
      deleteTarget = null;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo borrar.', 'error');
    }
  }
</script>

<section aria-labelledby="col-h">
  <div class="topbar"><h1 id="col-h">Colecciones</h1><span class="spacer"></span>
    {#if !editing}<button type="button" class="btn" onclick={() => start()}><Icon name="plus" size={16} />Nueva colección</button>{/if}
  </div>

  {#if editing}
    <div class="card">
      <div class="field"><label for="col-t">Nombre</label><input id="col-t" type="text" bind:value={editing.title} placeholder="Día de la Madre" /></div>
      <div class="field">
        <label for="col-q">Productos <span class="muted">({editing.productIds.length} elegidos)</span></label>
        <input id="col-q" type="search" bind:value={q} placeholder="Buscar producto…" />
      </div>
      <ul class="list" style="max-height:320px;overflow:auto;margin:8px 0">
        {#each list as p (p.id)}
          <li><label class="switch" style="width:100%"><input type="checkbox" checked={editing.productIds.includes(p.id)} onchange={() => toggle(p.id)} />{p.name}</label></li>
        {:else}
          <li class="muted">No hay productos que coincidan.</li>
        {/each}
      </ul>
      {#if editing.productIds.some((id) => !$products.some((p) => p.id === id))}
        <p class="small muted">Había productos borrados en esta colección: se quitarán al guardar.</p>
      {/if}
      <div class="row" style="gap:8px">
        <button type="button" class="btn" disabled={busy} onclick={save}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" class="btn ghost" disabled={busy} onclick={() => (editing = null)}>Cancelar</button>
      </div>
    </div>
  {:else}
    <p class="small muted" style="margin:0 0 8px">Agrupa productos por tema o temporada. Para mostrarlas en el inicio, usa el engranaje de la sección «Colecciones» en Apariencia.</p>
    <ul class="list">
      {#each $collections as c (c.id)}
        <li>
          <span><b>{c.title}</b> <span class="muted small">· {c.productIds.length} productos{c.productIds.length ? ` (${nameOf(c.productIds[0]!)}…)` : ''}</span></span>
          <span class="row" style="gap:4px">
            <button type="button" class="btn ghost sm" onclick={() => start(c)}><Icon name="pencil" size={16} />Editar</button>
            <button type="button" class="btn ghost sm" aria-label={`Borrar ${c.title}`} onclick={() => (deleteTarget = c)}><Icon name="trash" size={16} /></button>
          </span>
        </li>
      {:else}
        <li class="muted">Todavía no tienes colecciones.</li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Borrar colección"
  message={deleteTarget ? `¿Borrar la colección «${deleteTarget.title}»? Los productos no se borran.` : ''}
  confirmLabel="Borrar"
  danger
  onconfirm={confirmRemove}
  oncancel={() => (deleteTarget = null)}
/>
