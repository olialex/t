<script lang="ts">
  import { onMount } from 'svelte';
  import { allowed, applyHeld, booting, boot, config, connection, heldCount, logout, orders, repo, session, sync, tenant, unseenOrders } from '../state.ts';
  import { defaultTab, PLAN_LABEL, visibleTabs, type TabId } from '../../lib/plans.ts';
  import Icon from '../../components/Icon.svelte';
  import Login from './Login.svelte';
  import Dashboard from './Dashboard.svelte';
  import ProductsView from './ProductsView.svelte';
  import CollectionsView from './CollectionsView.svelte';
  import TeamView from './TeamView.svelte';
  import OrdersView from './OrdersView.svelte';
  import InventoryView from './InventoryView.svelte';
  import AppearanceView from './AppearanceView.svelte';
  import AssistantView from './AssistantView.svelte';
  import SettingsView from './SettingsView.svelte';
  import Locked from './Locked.svelte';
  import Notices from './Notices.svelte';
  import SyncChip from './SyncChip.svelte';
  import { makeUrls, storeBase } from '../../lib/urls.ts';

  let hash = $state('');
  onMount(() => {
    const read = () => (hash = location.hash.replace('#/', ''));
    read();
    addEventListener('hashchange', read);
    void boot();
    return () => removeEventListener('hashchange', read);
  });

  const tabs = $derived($session && $tenant ? visibleTabs($session, $tenant.plan) : []);
  const tab = $derived.by<TabId>(() => {
    const wanted = tabs.find((t) => t.id === hash);
    if (wanted) return wanted.id;
    return $session && $tenant ? defaultTab($session, $tenant.plan) : 'pedidos';
  });
  const current = $derived(tabs.find((t) => t.id === tab));
  const locked = $derived(current && !current.access.allowed);

  // Cambiar de pestaña es un buen momento para mezclar las novedades retenidas: la pantalla se redibuja igual.
  function go(id: string) { applyHeld(); location.hash = '#/' + id; }
  $effect(() => { if (tab === 'pedidos') unseenOrders.set(0); });

  const openOrders = $derived($orders.filter((o) => o.status === 'pending').length);
  // Enlace real a la tienda del comercio (/<cliente> en modo path).
  const storeUrl = $derived($config ? makeUrls(storeBase($config.slug)).home() : '/');
</script>

<a class="skip" href="#main">Saltar al contenido</a>
<Notices />

{#if $booting}
  <div class="login"><div class="skeleton" style="width:220px;height:24px" role="status" aria-label="Cargando"></div></div>
{:else if !$session}
  <Login />
{:else}
  <div class="shell">
    <nav class="side" aria-label="Panel">
      <div class="brand"><span>{$config?.name ?? 'Mi tienda'}</span><span class="chip accent" style="width:fit-content">Plan {$tenant ? PLAN_LABEL[$tenant.plan] : ''}</span></div>
      {#each tabs as t}
        <button type="button" class="nav-item" aria-current={t.id === tab ? 'page' : undefined} onclick={() => go(t.id)}>
          <Icon name={t.icon} size={20} /><span>{t.label}</span>
          {#if !t.access.allowed}<span class="count chip" title="Plan Premium">★</span>{/if}
          {#if t.id === 'pedidos' && openOrders > 0}<span class="count chip warn">{openOrders}</span>{/if}
        </button>
      {/each}
      <div class="side-foot">
        <a class="btn ghost sm" href={storeUrl} target="_blank" rel="noopener">Ver tienda</a>
        <span class="small muted">{$session.email}</span>
        <button type="button" class="btn ghost sm" onclick={logout}>Salir</button>
      </div>
    </nav>

    <main class="main" id="main" tabindex="-1">
      <div class="topbar">
        <h1>{current?.label ?? ''}</h1>
        <span class="spacer"></span>
        <SyncChip snap={$sync} connection={$connection} held={$heldCount} onrefresh={applyHeld} />
        <a class="btn ghost sm" href={storeUrl} target="_blank" rel="noopener" style="display:none" class:show-m={true}>Ver tienda</a>
        <button type="button" class="btn ghost sm" style="display:none" onclick={logout} class:show-m={true}>Salir</button>
      </div>

      {#if $repo?.demo && $session}
        <details class="card" style="margin-bottom:14px">
          <summary>Herramientas de la demo</summary>
          <div class="row" style="margin-top:10px">
            <button type="button" class="btn ghost sm" onclick={() => $repo?.demo?.simulateOrder()}>Simular pedido nuevo</button>
            <button type="button" class="btn ghost sm" onclick={async () => { await $repo?.demo?.setPlan($tenant?.plan === 'basic' ? 'premium' : 'basic'); location.reload(); }}>Cambiar a plan {$tenant?.plan === 'basic' ? 'Premium' : 'Básico'}</button>
            <button type="button" class="btn ghost sm" onclick={async () => { await $repo?.demo?.reset(); location.reload(); }}>Reiniciar datos</button>
          </div>
        </details>
      {/if}

      {#if locked}
        <Locked feature={current?.label ?? ''} />
      {:else if tab === 'dashboard'}<Dashboard {go} />
      {:else if tab === 'productos'}<ProductsView />
      {:else if tab === 'inventario'}<InventoryView />
      {:else if tab === 'colecciones'}<CollectionsView />
      {:else if tab === 'equipo'}<TeamView />
      {:else if tab === 'pedidos'}<OrdersView />
      {:else if tab === 'apariencia'}<AppearanceView />
      {:else if tab === 'asistente'}<AssistantView />
      {:else if tab === 'ajustes'}<SettingsView />
      {/if}
    </main>
  </div>
{/if}

<style>
  /* En móvil la barra lateral pasa abajo: "Ver tienda" y "Salir" suben a la barra superior. */
  :global(.show-m) { display: none !important; }
  @media (max-width: 820px) { :global(.show-m) { display: inline-flex !important; } }
</style>
