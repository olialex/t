<script lang="ts">
  import { PACKAGES, packageOf } from '../../lib/service.ts';
  import { onMount } from 'svelte';
  import { applyHeld, booting, boot, config, connection, heldCount, logout, orders, repo, session, sync, tenant, unseenOrders } from '../state.ts';
  import {
    defaultTab,
    partitionMobileTabs,
    visibleTabs,
    type TabId,
  } from '../../lib/plans.ts';
  import Icon from '../../components/Icon.svelte';
  import Login from './Login.svelte';
  import Dashboard from './Dashboard.svelte';
  import ProductsView from './ProductsView.svelte';
  import CollectionsView from './CollectionsView.svelte';
  import CategoriesView from './CategoriesView.svelte';
  import TeamView from './TeamView.svelte';
  import OrdersView from './OrdersView.svelte';
  import InventoryView from './InventoryView.svelte';
  import AppearanceView from './AppearanceView.svelte';
  import AssistantView from './AssistantView.svelte';
  import SettingsView from './SettingsView.svelte';
  import Notices from './Notices.svelte';
  import ThemeToggle from './ThemeToggle.svelte';
  import { initTheme } from '../theme.ts';
  import { groupOf, groupTabs, toggleGroup } from '../../lib/nav-groups.ts';
  import SyncChip from './SyncChip.svelte';
  import { makeUrls, storeBase } from '../../lib/urls.ts';

  let hash = $state('');

  onMount(() => {
    const read = () => (hash = location.hash.replace(/^#\/?/, ''));
    read();
    initTheme();
    addEventListener('hashchange', read);
    void boot();
    return () => removeEventListener('hashchange', read);
  });

  const hashParts = $derived(hash.split('/'));
  const hashTab = $derived(hashParts[0] ?? '');
  const hashSub = $derived(hashParts[1] ?? '');

  const tabs = $derived($session && $tenant ? visibleTabs($session, $tenant.plan) : []);
  const tab = $derived.by<TabId>(() => {
    const wanted = tabs.find((t) => t.id === hashTab);
    if (wanted) return wanted.id;
    return $session && $tenant ? defaultTab($session, $tenant.plan) : 'pedidos';
  });
  const current = $derived(tabs.find((t) => t.id === tab));
  const nav = $derived(groupTabs(tabs));

  // Grupo abierto del menú: uno a la vez. Al ir a una pestaña, su grupo se abre solo.
  let openGroup = $state<string | null>(null);
  $effect(() => { const g = groupOf(tab); if (g) openGroup = g; });

  const mobileNav = $derived(partitionMobileTabs(tabs));
  const drawerTabActive = $derived(mobileNav.drawer.some((t) => t.id === tab));
  let drawerOpen = $state(false);
  let drawerEl: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!drawerEl) return;
    if (drawerOpen && !drawerEl.open) drawerEl.showModal();
    else if (!drawerOpen && drawerEl.open) drawerEl.close();
  });

  // Cambiar de pestaña es un buen momento para mezclar las novedades retenidas: la pantalla se redibuja igual.
  function go(id: string) {
    drawerOpen = false;
    applyHeld();
    location.hash = '#/' + id;
  }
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
      <div class="brand">
        <span class="brand-ic" aria-hidden="true">{($config?.name ?? 'M').trim().charAt(0).toUpperCase() || 'M'}</span>
        <span class="brand-tx"><span>{$config?.name ?? 'Mi tienda'}</span><span class="chip accent" style="width:fit-content">Plan {$tenant ? PACKAGES[packageOf($tenant.dbPlan ?? ($tenant.plan === 'premium' ? 'pro' : 'basic'))].label : ''}</span></span>
      </div>
      {#snippet item(t: (typeof tabs)[number])}
        <button type="button" class="nav-item" aria-current={t.id === tab ? 'page' : undefined} onclick={() => go(t.id)}>
          <Icon name={t.icon} size={20} /><span>{t.label}</span>
          {#if t.id === 'pedidos' && openOrders > 0}<span class="count chip warn">{openOrders}</span>{/if}
        </button>
      {/snippet}

      <div class="side-nav">
      {#each nav.pinned as t (t.id)}{@render item(t)}{/each}

      {#each nav.groups as g (g.id)}
        {@const open = openGroup === g.id}
        {@const hasActive = g.items.some((t) => t.id === tab)}
        <div class="nav-group" class:open>
          <button type="button" class="nav-group-head" aria-expanded={open} aria-controls={`ng-${g.id}`} onclick={() => (openGroup = toggleGroup(openGroup, g.id))}>
            <span>{g.label}</span>
            {#if hasActive && !open}<span class="nav-dot" aria-label="Aquí estás"></span>{/if}
            <span class="nav-chev" aria-hidden="true"></span>
          </button>
          <div class="nav-group-items" id={`ng-${g.id}`} hidden={!open}>
            {#each g.items as t (t.id)}{@render item(t)}{/each}
          </div>
        </div>
      {/each}
      </div>
      <div class="side-foot">
        <ThemeToggle />
        <div class="side-foot-row">
          <a class="btn ghost sm" href={storeUrl} target="_blank" rel="noopener">Ver tienda</a>
          <button type="button" class="btn ghost sm" onclick={logout}>Salir</button>
        </div>
        <span class="small muted" title={$session.email}>{$session.email}</span>
      </div>
    </nav>

    <main class="main" id="main" tabindex="-1">
      <div class="topbar topbar-shell">
        <h1>{current?.label ?? ''}</h1>
        <span class="spacer"></span>
        <SyncChip snap={$sync} connection={$connection} held={$heldCount} onrefresh={applyHeld} />
      </div>

      {#if $repo?.demo && $session}
        <details class="card" style="margin-bottom:14px">
          <summary>Herramientas de la demo</summary>
          <div class="row" style="margin-top:10px">
            <button type="button" class="btn ghost sm" onclick={() => $repo?.demo?.simulateOrder()}>Simular pedido nuevo</button>
            <button type="button" class="btn ghost sm" onclick={async () => { await $repo?.demo?.setPlan($tenant?.plan === 'basic' ? 'premium' : 'basic'); location.reload(); }}>Cambiar a plan {$tenant?.plan === 'basic' ? 'Pro' : 'Esencial'}</button>
            <button type="button" class="btn ghost sm" onclick={async () => { await $repo?.demo?.reset(); location.reload(); }}>Reiniciar datos</button>
          </div>
        </details>
      {/if}

      {#if tab === 'asistente'}<AssistantView />
      {:else if tab === 'dashboard'}<Dashboard {go} />
      {:else if tab === 'productos'}<ProductsView />
      {:else if tab === 'inventario'}<InventoryView />
      {:else if tab === 'categorias'}<CategoriesView />
      {:else if tab === 'colecciones'}<CollectionsView />
      {:else if tab === 'equipo'}<TeamView />
      {:else if tab === 'pedidos'}<OrdersView />
      {:else if tab === 'apariencia'}<AppearanceView />
      {:else if tab === 'ajustes'}<SettingsView focusTarget={hashSub} />
      {/if}
    </main>

    <nav
      class="m-bottom-nav"
      aria-label="Navegación móvil"
      style:grid-template-columns={`repeat(${mobileNav.primary.length + 1}, minmax(0, 1fr))`}
    >
      {#each mobileNav.primary as t (t.id)}
        <button
          type="button"
          class="m-nav-btn"
          aria-current={t.id === tab ? 'page' : undefined}
          onclick={() => go(t.id)}
        >
          <Icon name={t.icon} size={20} />
          <span>{t.label}</span>
          {#if t.id === 'pedidos' && openOrders > 0}<span class="m-badge chip warn">{openOrders}</span>{/if}
        </button>
      {/each}
      <button
        type="button"
        class="m-nav-btn"
        class:is-active={drawerTabActive || drawerOpen}
        data-active={drawerTabActive ? 'true' : undefined}
        aria-expanded={drawerOpen}
        aria-controls="m-nav-drawer"
        onclick={() => (drawerOpen = true)}
      >
        <Icon name="menu" size={20} />
        <span>Menú</span>
        {#if drawerTabActive}<span class="m-dot" aria-hidden="true"></span>{/if}
      </button>
    </nav>

    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <dialog
      id="m-nav-drawer"
      bind:this={drawerEl}
      class="m-drawer"
      aria-labelledby="m-drawer-title"
      onclose={() => { drawerOpen = false; }}
      onclick={(e) => { if (e.target === drawerEl) drawerOpen = false; }}
    >
      <div class="m-drawer-handle" aria-hidden="true"></div>
      <div class="m-drawer-head">
        <div class="m-drawer-brand">
          <strong id="m-drawer-title">{$config?.name ?? 'Mi tienda'}</strong>
          <span class="chip accent" style="width:fit-content">Plan {$tenant ? PACKAGES[packageOf($tenant.dbPlan ?? ($tenant.plan === 'premium' ? 'pro' : 'basic'))].label : ''}</span>
        </div>
        <button type="button" class="btn ghost sm icon" aria-label="Cerrar menú" onclick={() => (drawerOpen = false)}>
          <Icon name="close" size={18} />
        </button>
      </div>

      <div class="m-drawer-body">
        {#if mobileNav.drawer.length}
          <div class="m-drawer-list" role="list">
            {#each mobileNav.drawer as t (t.id)}
              <button
                type="button"
                class="m-drawer-item"
                aria-current={t.id === tab ? 'page' : undefined}
                onclick={() => go(t.id)}
              >
                <Icon name={t.icon} size={20} />
                <span>{t.label}</span>
                {#if t.id === 'pedidos' && openOrders > 0}<span class="chip warn" style="margin-left:auto">{openOrders}</span>{/if}
              </button>
            {/each}
          </div>
        {/if}

        <div class="m-drawer-foot">
          <ThemeToggle />
          <a class="btn m-drawer-store" href={storeUrl} target="_blank" rel="noopener">
            <Icon name="web" size={17} />
            Ver tienda
          </a>
          <div class="m-drawer-account">
            <span class="small muted">{$session.email}</span>
            <button type="button" class="btn ghost sm" onclick={() => { drawerOpen = false; logout(); }}>
              Salir
            </button>
          </div>
        </div>
      </div>
    </dialog>
  </div>
{/if}
