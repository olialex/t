<script lang="ts">
  /** Colecciones: crear, renombrar, elegir sus productos y borrar. Se guardan al pulsar «Guardar». */
  import Icon from '../../components/Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { collections, notify, products, repo } from '../state.ts';
  import type { Collection } from '../../types.ts';

  let editing = $state<{ id?: string; title: string; productIds: string[] } | null>(null);
  let deleteTarget = $state<Collection | null>(null);
  let q = $state('');
  let onlyChosen = $state(false);
  let busy = $state(false);

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const byId = $derived(new Map($products.map((p) => [p.id, p])));
  const thumb = (id: string) => { const i = byId.get(id)?.images[0]; return i ? i.thumb || i.src : ''; };

  const list = $derived(
    $products
      .filter((p) => (!q.trim() || norm(p.name).includes(norm(q))) && (!onlyChosen || editing?.productIds.includes(p.id)))
      .slice(0, 200),
  );
  const missing = $derived(editing ? editing.productIds.filter((id) => !byId.has(id)).length : 0);
  const titleError = $derived(editing && !editing.title.trim() ? 'Escribe un nombre.' : '');

  function start(c?: Collection) {
    q = ''; onlyChosen = false;
    editing = c ? { id: c.id, title: c.title, productIds: [...c.productIds] } : { title: '', productIds: [] };
  }
  function toggle(id: string) {
    if (!editing) return;
    editing.productIds = editing.productIds.includes(id) ? editing.productIds.filter((x) => x !== id) : [...editing.productIds, id];
  }
  const selectShown = () => { if (editing) editing.productIds = [...new Set([...editing.productIds, ...list.map((p) => p.id)])]; };
  const clearAll = () => { if (editing) editing.productIds = []; };

  async function save() {
    if (!editing || busy || titleError) return;
    busy = true;
    try {
      const saved = await $repo!.saveCollection({ id: editing.id, title: editing.title.trim(), productIds: editing.productIds });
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

<section aria-label="Colecciones">
  {#if editing}
    <form class="col-edit" onsubmit={(e) => { e.preventDefault(); void save(); }}>
      <div class="card col-side">
        <h2 class="card-title">{editing.id ? 'Editar colección' : 'Nueva colección'}</h2>
        <div class="field">
          <label for="col-t">Nombre</label>
          <input id="col-t" type="text" bind:value={editing.title} placeholder="Día de la Madre" maxlength="60" aria-invalid={titleError ? 'true' : undefined} />
          {#if titleError}<p class="hint" style="color:var(--a-bad)">{titleError}</p>{/if}
        </div>
        <p class="small muted" style="margin:0 0 8px">{editing.productIds.length} {editing.productIds.length === 1 ? 'producto elegido' : 'productos elegidos'}</p>
        {#if missing}<p class="small muted">Había {missing} producto(s) borrado(s): se quitarán al guardar.</p>{/if}
        <div class="row" style="gap:8px;margin-top:12px">
          <button type="submit" class="btn" disabled={busy || !!titleError}>{busy ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" class="btn ghost" disabled={busy} onclick={() => (editing = null)}>Cancelar</button>
        </div>
      </div>

      <div class="card col-pick">
        <div class="col-tools">
          <label class="sr-only" for="col-q">Buscar producto</label>
          <input id="col-q" type="search" bind:value={q} placeholder="Buscar producto…" />
          <label class="switch"><input type="checkbox" bind:checked={onlyChosen} />Solo elegidos</label>
          <button type="button" class="btn ghost sm" onclick={selectShown}>Elegir los que se ven</button>
          <button type="button" class="btn ghost sm" onclick={clearAll} disabled={!editing.productIds.length}>Quitar todos</button>
        </div>
        <ul class="col-products">
          {#each list as p (p.id)}
            {@const on = editing.productIds.includes(p.id)}
            <li>
              <label class="col-prod" class:on>
                <input type="checkbox" checked={on} onchange={() => toggle(p.id)} />
                {#if thumb(p.id)}<img src={thumb(p.id)} alt="" width="44" height="44" loading="lazy" />{:else}<span class="col-ph" aria-hidden="true"></span>{/if}
                <span class="col-prod-name">{p.name}</span>
                {#if on}<Icon name="check" size={16} />{/if}
              </label>
            </li>
          {:else}
            <li class="muted" style="padding:12px">No hay productos que coincidan.</li>
          {/each}
        </ul>
      </div>
    </form>
  {:else}
    <div class="row between" style="margin-bottom:14px;gap:12px">
      <p class="small muted" style="margin:0;max-width:60ch">Agrupa productos por tema o temporada. Para mostrarlas en el inicio, usa el engranaje de la sección «Colecciones» en Apariencia.</p>
      <button type="button" class="btn" onclick={() => start()}><Icon name="plus" size={16} />Nueva colección</button>
    </div>

    {#if $collections.length}
      <ul class="col-grid">
        {#each $collections as c (c.id)}
          {@const shown = c.productIds.filter((id) => thumb(id)).slice(0, 4)}
          <li class="card col-card">
            <div class="col-collage" class:one={shown.length === 1} aria-hidden="true">
              {#each shown as id (id)}<img src={thumb(id)} alt="" loading="lazy" />{:else}<span class="col-empty"><Icon name="tag" size={28} /></span>{/each}
            </div>
            <div class="col-body">
              <h2 class="col-name">{c.title}</h2>
              <span class="chip">{c.productIds.length} {c.productIds.length === 1 ? 'producto' : 'productos'}</span>
            </div>
            <div class="col-acts">
              <button type="button" class="btn ghost sm" onclick={() => start(c)}><Icon name="pencil" size={16} />Editar</button>
              <button type="button" class="btn ghost sm" aria-label={`Borrar ${c.title}`} onclick={() => (deleteTarget = c)}><Icon name="trash" size={16} /></button>
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <div class="card" style="text-align:center;padding:32px 16px">
        <p style="margin:0 0 12px">Todavía no tienes colecciones.</p>
        <button type="button" class="btn" onclick={() => start()}><Icon name="plus" size={16} />Crear la primera</button>
      </div>
    {/if}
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
