<script lang="ts">
  /** Categorías de la tienda: crear, renombrar, mover (2 niveles) y borrar. Todo se guarda al instante. */
  import { tick } from 'svelte';
  import type { Category } from '../../types.ts';
  import { categories, deleteCategory, products, saveCategory } from '../state.ts';
  import { categoryTree, deleteBlockedReason, productCounts } from '../../lib/category-admin.ts';
  import Icon from '../../components/Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';

  let name = $state('');
  let parentId = $state('');
  let busy = $state(false);
  let nameEl: HTMLInputElement | undefined = $state();

  let editing = $state<string | null>(null);
  let editName = $state('');
  let editParent = $state('');

  let confirmOpen = $state(false);
  let toDelete = $state<Category | null>(null);

  const counts = $derived(productCounts($products));
  const tree = $derived(categoryTree($categories, counts));
  const roots = $derived($categories.filter((c) => !c.parentId));

  async function create(e: Event) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const saved = await saveCategory({ name, parentId: parentId || null });
    busy = false;
    if (saved) { name = ''; await tick(); nameEl?.focus(); }
  }
  async function addChild(c: Category) {
    parentId = c.id;
    await tick();
    nameEl?.focus();
    nameEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function startEdit(c: Category) { editing = c.id; editName = c.name; editParent = c.parentId ?? ''; }
  async function saveEdit(e: Event) {
    e.preventDefault();
    if (!editing || busy) return;
    busy = true;
    const saved = await saveCategory({ id: editing, name: editName, parentId: editParent || null });
    busy = false;
    if (saved) editing = null;
  }
  function askDelete(c: Category) { toDelete = c; confirmOpen = true; }
  async function doDelete() { if (toDelete) await deleteCategory(toDelete.id); toDelete = null; }
  const blocked = (c: Category) => deleteBlockedReason(c.id, $categories, counts);
</script>

{#snippet editor(c: Category)}
  <form class="cat-edit" onsubmit={saveEdit}>
    <label class="sr-only" for={`ce-${c.id}`}>Nombre de la categoría</label>
    <input id={`ce-${c.id}`} type="text" bind:value={editName} maxlength="60" />
    {#if !c.parentId && $categories.some((x) => x.parentId === c.id)}
      <span class="hint">Tiene subcategorías, por eso queda como principal.</span>
    {:else}
      <label class="sr-only" for={`cp-${c.id}`}>Dentro de</label>
      <select id={`cp-${c.id}`} bind:value={editParent}>
        <option value="">Categoría principal</option>
        {#each roots.filter((r) => r.id !== c.id) as r}<option value={r.id}>Dentro de: {r.name}</option>{/each}
      </select>
    {/if}
    <button class="btn sm" type="submit" disabled={busy}>Guardar</button>
    <button class="btn ghost sm" type="button" onclick={() => (editing = null)}>Cancelar</button>
  </form>
{/snippet}

<form class="card cat-new" onsubmit={create}>
  <h2>Nueva categoría</h2>
  <div class="row form-row">
    <div class="field" style="flex:2 1 200px;margin:0">
      <label for="cat-name">Nombre</label>
      <input id="cat-name" type="text" bind:this={nameEl} bind:value={name} maxlength="60" placeholder="Ej: Calzado" autocomplete="off" />
    </div>
    <div class="field" style="flex:1 1 180px;margin:0">
      <label for="cat-parent">Dentro de</label>
      <select id="cat-parent" bind:value={parentId}>
        <option value="">Categoría principal</option>
        {#each roots as r}<option value={r.id}>{r.name}</option>{/each}
      </select>
    </div>
    <button class="btn" type="submit" disabled={busy || name.trim().length < 2}><Icon name="plus" size={16} />Crear</button>
  </div>
</form>

{#if tree.length === 0}
  <div class="card empty" style="margin-top:12px"><p style="margin:0">Aún no tienes categorías. Crea la primera arriba: tus productos se ordenan por ellas.</p></div>
{:else}
  <ul class="cat-list">
    {#each tree as n (n.category.id)}
      <li class="card cat-card">
        <div class="cat-head">
          <span class="cat-ic" aria-hidden="true"><Icon name="folder" size={18} /></span>
          {#if editing === n.category.id}
            {@render editor(n.category)}
          {:else}
            <div class="cat-name"><b>{n.category.name}</b><span class="chip">{n.total} producto{n.total === 1 ? '' : 's'}</span></div>
            <div class="cat-acts">
              <button class="btn ghost sm" type="button" onclick={() => addChild(n.category)}>+ Subcategoría</button>
              <button class="btn ghost sm" type="button" onclick={() => startEdit(n.category)} aria-label={`Editar ${n.category.name}`}>Editar</button>
              <button class="btn danger sm" type="button" onclick={() => askDelete(n.category)} aria-label={`Eliminar ${n.category.name}`} title={blocked(n.category) ?? undefined}>Eliminar</button>
            </div>
          {/if}
        </div>
        {#if n.children.length}
          <ul class="cat-kids">
            {#each n.children as k (k.id)}
              <li class="cat-kid">
                {#if editing === k.id}
                  {@render editor(k)}
                {:else}
                  <span class="cat-kid-name">{k.name} <span class="muted small">· {counts.get(k.id) ?? 0}</span></span>
                  <button class="btn ghost sm" type="button" onclick={() => startEdit(k)} aria-label={`Editar ${k.name}`}>Editar</button>
                  <button class="btn danger sm" type="button" onclick={() => askDelete(k)} aria-label={`Eliminar ${k.name}`} title={blocked(k) ?? undefined}>Eliminar</button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<ConfirmDialog
  bind:open={confirmOpen}
  title="Eliminar categoría"
  message={toDelete ? (blocked(toDelete) ?? `¿Eliminar «${toDelete.name}»? Esta acción no se puede deshacer.`) : ''}
  confirmLabel="Eliminar"
  onconfirm={doDelete}
/>
