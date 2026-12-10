<script lang="ts">
  import { onMount } from 'svelte';
  import { audit, boot, booting, loadAudit, loading, logout, notices, refresh, superSession, sync, tenants } from '../state.ts';
  import { resolveEffectiveAdminTheme, toggleAdminTheme, type AdminThemeChoice } from '../../theme.ts';
  import Icon from '../../../components/Icon.svelte';
  import SyncChip from '../../components/SyncChip.svelte';
  import SuperLogin from './SuperLogin.svelte';
  import TenantsView from './TenantsView.svelte';
  import AuditView from './AuditView.svelte';
  import IconsView from './IconsView.svelte';
  import FontsView from './FontsView.svelte';

  let tab = $state<'tiendas' | 'iconos' | 'fuentes' | 'auditoria'>('tiendas');
  let adminTheme = $state<AdminThemeChoice>('light');

  onMount(() => {
    adminTheme = resolveEffectiveAdminTheme();
    void boot();
  });

  function show(next: 'tiendas' | 'iconos' | 'fuentes' | 'auditoria') {
    tab = next;
    if (next === 'auditoria') void loadAudit();
  }
</script>

<a class="skip" href="#main">Saltar al contenido</a>

<div class="toasts" role="status" aria-live="polite">
  {#each $notices as n (n.id)}<div class="toast" class:error={n.kind === 'error'}>{n.text}</div>{/each}
</div>

{#if $booting}
  <div class="login"><div class="skeleton" style="width:220px;height:24px" role="status" aria-label="Cargando"></div></div>
{:else if !$superSession}
  <SuperLogin />
{:else}
  <main class="main" id="main" tabindex="-1" style="max-width:1100px;margin:0 auto">
    <div class="topbar">
      <h1>Superadmin</h1>
      <span class="spacer"></span>
      <SyncChip snap={$sync} />
      <button
        type="button"
        class="btn ghost sm"
        aria-pressed={adminTheme === 'dark'}
        onclick={() => (adminTheme = toggleAdminTheme(adminTheme))}
      >
        <Icon name={adminTheme === 'dark' ? 'sun' : 'moon'} size={15} />
        <span>{adminTheme === 'dark' ? 'Claro' : 'Oscuro'}</span>
      </button>
      <button type="button" class="btn ghost sm" onclick={refresh} disabled={$loading}>{$loading ? 'Actualizando…' : 'Actualizar'}</button>
      <button type="button" class="btn ghost sm" onclick={logout}>Salir</button>
    </div>

    <div class="pill-tabs" role="group" aria-label="Secciones" style="margin-bottom:14px">
      <button type="button" class="pill" aria-pressed={tab === 'tiendas'} onclick={() => show('tiendas')}>Tiendas · {$tenants.length}</button>
      <button type="button" class="pill" aria-pressed={tab === 'iconos'} onclick={() => show('iconos')}>Iconos</button>
      <button type="button" class="pill" aria-pressed={tab === 'fuentes'} onclick={() => show('fuentes')}>Fuentes</button>
      <button type="button" class="pill" aria-pressed={tab === 'auditoria'} onclick={() => show('auditoria')}>Historial</button>
    </div>

    {#if tab === 'tiendas'}<TenantsView />{:else if tab === 'iconos'}<IconsView />{:else if tab === 'fuentes'}<FontsView />{:else}<AuditView entries={$audit} />{/if}
  </main>
{/if}
