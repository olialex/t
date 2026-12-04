<script lang="ts">
  import Sheet from '../../components/Sheet.svelte';
  import Credentials from './Credentials.svelte';
  import NewTenantSheet from './NewTenantSheet.svelte';
  import { deleteTenant, resetOwnerPassword, tenants, updateTenant } from '../state.ts';
  import { AI_LABEL, AI_PLANS, filterTenants, PLAN_LABEL, STATUS_LABEL, TENANT_PLANS, tenantCounts, type AiPlan, type TenantFilter, type TenantPlan, type TenantRow } from '../../../lib/super.ts';
  import { makeUrls, storeBase } from '../../../lib/urls.ts';
  import type { OwnerCredentials } from '../types.ts';

  let query = $state('');
  let filter = $state<TenantFilter>('all');
  let creating = $state(false);

  const counts = $derived(tenantCounts($tenants));
  const visible = $derived(filterTenants($tenants, query, filter));
  const FILTERS: [TenantFilter, string][] = [['all', 'Todas'], ['active', 'Activas'], ['suspended', 'Suspendidas'], ['archived', 'Archivadas'], ['basic', 'Básico'], ['paid', 'De pago']];

  const date = (iso: string) => new Date(iso).toLocaleDateString('es', { dateStyle: 'medium' });
  const storeUrl = (t: TenantRow) => makeUrls(storeBase(t.slug)).home();

  // ---- Suspender ----
  let suspendOpen = $state(false);
  let suspendTarget = $state<TenantRow | null>(null);
  let reason = $state('');
  function askSuspend(t: TenantRow) { suspendTarget = t; reason = ''; suspendOpen = true; }
  function confirmSuspend() {
    if (suspendTarget) updateTenant(suspendTarget.id, { status: 'suspended', suspendedReason: reason.trim() || null });
    suspendOpen = false;
  }

  // ---- Eliminar para siempre (solo archivadas; hay que escribir la dirección) ----
  let delOpen = $state(false);
  let delTarget = $state<TenantRow | null>(null);
  let delSlug = $state('');
  let delBusy = $state(false);
  function askDelete(t: TenantRow) { delTarget = t; delSlug = ''; delOpen = true; }
  async function confirmDelete() {
    if (!delTarget) return;
    delBusy = true;
    const ok = await deleteTenant(delTarget.id, delSlug.trim());
    delBusy = false;
    if (ok) delOpen = false;
  }

  // ---- Contraseña del dueño ----
  let pwOpen = $state(false);
  let pwTarget = $state<TenantRow | null>(null);
  let pwBusy = $state(false);
  let pwResult = $state<OwnerCredentials | null>(null);
  function askPassword(t: TenantRow) { pwTarget = t; pwResult = null; pwOpen = true; }
  async function confirmPassword() {
    if (!pwTarget) return;
    pwBusy = true;
    pwResult = await resetOwnerPassword(pwTarget.id);
    pwBusy = false;
  }
  $effect(() => { if (!pwOpen) { pwResult = null; pwBusy = false; } });
</script>

{#snippet actions(t: TenantRow)}
  <div class="sup-acts">
    <a class="btn ghost sm" href={'/admin?t=' + t.slug} target="_blank" rel="noopener" aria-label={`Abrir el panel de ${t.name}`}>Panel</a>
    <a class="btn ghost sm" href={storeUrl(t)} target="_blank" rel="noopener" aria-label={`Ver la tienda ${t.name}`}>Tienda</a>
    {#if t.status === 'active'}
      <button type="button" class="btn danger sm" onclick={() => askSuspend(t)} aria-label={`Suspender ${t.name}`}>Suspender</button>
      <button type="button" class="btn ghost sm" onclick={() => updateTenant(t.id, { status: 'archived' })} aria-label={`Archivar ${t.name}`}>Archivar</button>
    {:else if t.status === 'suspended'}
      <button type="button" class="btn sm" onclick={() => updateTenant(t.id, { status: 'active' })} aria-label={`Reactivar ${t.name}`}>Reactivar</button>
      <button type="button" class="btn ghost sm" onclick={() => updateTenant(t.id, { status: 'archived' })} aria-label={`Archivar ${t.name}`}>Archivar</button>
    {:else}
      <button type="button" class="btn sm" onclick={() => updateTenant(t.id, { status: 'active' })} aria-label={`Restaurar ${t.name}`}>Restaurar</button>
      <button type="button" class="btn danger sm" onclick={() => askDelete(t)} aria-label={`Eliminar para siempre ${t.name}`}>Eliminar</button>
    {/if}
    <button type="button" class="btn ghost sm" onclick={() => askPassword(t)} aria-label={`Restablecer la contraseña del dueño de ${t.name}`}>Contraseña</button>
  </div>
{/snippet}

{#snippet planSelect(t: TenantRow)}
  <div class="sup-plans">
    <select value={t.plan} aria-label={`Plan de ${t.name}`} style="width:auto" onchange={(e) => updateTenant(t.id, { plan: e.currentTarget.value as TenantPlan })}>
      {#each TENANT_PLANS as p}<option value={p}>{PLAN_LABEL[p]}</option>{/each}
    </select>
    <select value={t.aiPlan} aria-label={`Asistente de ${t.name}`} style="width:auto" onchange={(e) => updateTenant(t.id, { aiPlan: e.currentTarget.value as AiPlan })}>
      {#each AI_PLANS as p}<option value={p}>{AI_LABEL[p]}</option>{/each}
    </select>
  </div>
{/snippet}

<div class="grid kpis" style="margin-bottom:12px">
  <div class="card kpi"><span class="muted small">Tiendas</span><b>{counts.all}</b></div>
  <div class="card kpi"><span class="muted small">Activas</span><b>{counts.active}</b></div>
  <div class="card kpi"><span class="muted small">Suspendidas</span><b>{counts.suspended}</b></div>
  <div class="card kpi"><span class="muted small">De pago</span><b>{counts.paid}</b></div>
</div>

<div class="sup-tools">
  <div class="grow">
    <label class="sr-only" for="t-q">Buscar tienda</label>
    <input id="t-q" type="search" placeholder="Buscar por nombre, dirección o correo…" bind:value={query} />
  </div>
  <button type="button" class="btn" onclick={() => (creating = true)}>Nueva tienda</button>
</div>

<div class="pill-tabs" role="group" aria-label="Filtrar tiendas" style="margin-bottom:12px">
  {#each FILTERS as [id, label]}
    <button type="button" class="pill" aria-pressed={filter === id} onclick={() => (filter = id)}>{label} · {counts[id]}</button>
  {/each}
</div>

{#if visible.length === 0}
  <div class="card"><p class="muted" style="margin:0">{$tenants.length === 0 ? 'Todavía no hay tiendas. Crea la primera.' : 'Ninguna tienda coincide con la búsqueda.'}</p></div>
{:else}
  <div class="tablewrap sup-table">
    <table class="t" style="min-width:860px">
      <caption class="sr-only">Tiendas de la plataforma</caption>
      <thead><tr><th scope="col">Tienda</th><th scope="col">Plan y asistente</th><th scope="col">Estado</th><th scope="col" class="right">Productos</th><th scope="col" class="right">Pedidos 30 d</th><th scope="col">Acciones</th></tr></thead>
      <tbody>
        {#each visible as t (t.id)}
          <tr class:off={t.status === 'suspended'}>
            <td><div class="sup-name"><b>{t.name}</b><span class="small muted">/{t.slug} · {t.ownerEmail ?? 'sin dueño'}</span><span class="small muted">Desde {date(t.createdAt)}</span></div></td>
            <td>{@render planSelect(t)}</td>
            <td><span class={`chip ${t.status === 'active' ? 'ok' : t.status === 'suspended' ? 'bad' : ''}`}>{STATUS_LABEL[t.status]}</span>{#if t.suspendedReason}<div class="small muted" style="margin-top:4px">{t.suspendedReason}</div>{/if}</td>
            <td class="right">{t.products}</td>
            <td class="right">{t.orders30d}</td>
            <td>{@render actions(t)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="sup-cards" style="display:grid;gap:10px">
    {#each visible as t (t.id)}
      <article class="sup-card" style={t.status === 'suspended' ? 'opacity:.85' : ''}>
        <div class="row between">
          <div class="sup-name"><b>{t.name}</b><span class="small muted">/{t.slug}</span></div>
          <span class={`chip ${t.status === 'active' ? 'ok' : t.status === 'suspended' ? 'bad' : ''}`}>{STATUS_LABEL[t.status]}</span>
        </div>
        {#if t.suspendedReason}<span class="small muted">Motivo: {t.suspendedReason}</span>{/if}
        <div class="meta"><span>{t.ownerEmail ?? 'sin dueño'}</span><span>{t.products} productos</span><span>{t.orders30d} pedidos (30 d)</span></div>
        <div class="row">{@render planSelect(t)}</div>
        {@render actions(t)}
      </article>
    {/each}
  </div>
{/if}

<NewTenantSheet bind:open={creating} />

<Sheet bind:open={suspendOpen} title="Suspender tienda">
  {#if suspendTarget}
    <p>Se suspenderá <b>{suspendTarget.name}</b>: la tienda dejará de verse al público (aparecerá «no disponible») y su equipo no podrá hacer cambios. Puedes reactivarla cuando quieras.</p>
    <div class="field">
      <label for="s-reason">Motivo (solo lo ves tú)</label>
      <input id="s-reason" type="text" bind:value={reason} placeholder="Ej.: pago pendiente" />
    </div>
    <div class="row"><button type="button" class="btn danger" onclick={confirmSuspend}>Suspender</button><button type="button" class="btn ghost" onclick={() => (suspendOpen = false)}>Cancelar</button></div>
  {/if}
</Sheet>

<Sheet bind:open={delOpen} title="Eliminar para siempre">
  {#if delTarget}
    <p>Vas a borrar <b>{delTarget.name}</b> y no se puede deshacer. Si la tienda tiene pedidos u otros datos, el sistema no la borrará (déjala archivada).</p>
    <div class="field">
      <label for="d-slug">Escribe <b>{delTarget.slug}</b> para confirmar</label>
      <input id="d-slug" type="text" bind:value={delSlug} autocomplete="off" autocapitalize="none" spellcheck="false" />
    </div>
    <div class="row"><button type="button" class="btn danger" disabled={delBusy || delSlug.trim() !== delTarget.slug} onclick={confirmDelete}>{delBusy ? 'Eliminando…' : 'Eliminar'}</button><button type="button" class="btn ghost" onclick={() => (delOpen = false)}>Cancelar</button></div>
  {/if}
</Sheet>

<Sheet bind:open={pwOpen} title="Contraseña del dueño">
  {#if pwTarget}
    {#if pwResult}
      <p>Nueva contraseña temporal para <b>{pwTarget.name}</b>. Envíasela al dueño; la anterior ya no sirve.</p>
      <Credentials owner={pwResult} />
      <div class="row" style="margin-top:14px"><button type="button" class="btn" onclick={() => (pwOpen = false)}>Listo</button></div>
    {:else}
      <p>Se generará una contraseña temporal nueva para el dueño de <b>{pwTarget.name}</b> ({pwTarget.ownerEmail ?? 'sin correo'}). La actual dejará de funcionar.</p>
      <div class="row"><button type="button" class="btn" disabled={pwBusy} onclick={confirmPassword}>{pwBusy ? 'Generando…' : 'Generar contraseña'}</button><button type="button" class="btn ghost" onclick={() => (pwOpen = false)}>Cancelar</button></div>
    {/if}
  {/if}
</Sheet>
