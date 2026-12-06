<script lang="ts">
  import { onMount } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import type { NavLink } from '../types.ts';
  import { cartCount, closePanel, openPanel, panel } from '../stores/index.ts';
  import { makeUrls } from '../lib/urls.ts';

  let {
    storeName,
    nav,
    path,
    whatsappUrl,
    base,
  }: { storeName: string; nav: NavLink[]; path: string; whatsappUrl: string; base: string } = $props();

  const urls = $derived(makeUrls(base));
  // Ruta sin el prefijo del comercio (/demo/colecciones -> /colecciones)
  const rel = $derived(urls.strip(path));

  // Para marcar "Catálogo" como activo cuando la URL tiene #catalogo.
  let hash = $state('');
  onMount(() => {
    hash = location.hash;
    const update = () => (hash = location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  });

  const onHome = $derived(rel === '/');
  const onCollections = $derived(rel.startsWith('/colecciones'));
  const onCatalog = $derived((onHome && hash === '#catalogo') || rel.startsWith('/catalogo'));
</script>

<nav class="bottom-nav" aria-label="Navegación móvil">
  <a href={urls.home()} class="bn-item" aria-current={onHome && !onCatalog ? 'page' : undefined}>
    <Icon name="home" /><span>Inicio</span>
  </a>
  <a href={urls.catalog()} class="bn-item" aria-current={onCatalog ? 'page' : undefined}>
    <Icon name="grid" /><span>Catálogo</span>
  </a>
  <button type="button" class="bn-item" aria-haspopup="dialog" onclick={() => openPanel('cart')}>
    <span class="bn-icon">
      <Icon name="bag" />
      {#if $cartCount > 0}<span class="bn-badge" aria-hidden="true">{$cartCount}</span>{/if}
    </span>
    <span>Bolsa<span class="sr-only">, {$cartCount} productos</span></span>
  </button>
  <a href={urls.collections()} class="bn-item" aria-current={onCollections ? 'page' : undefined}>
    <Icon name="sparkles" /><span>Colecciones</span>
  </a>
  <button type="button" class="bn-item" aria-haspopup="dialog" aria-expanded={$panel === 'menu'} onclick={() => openPanel('menu')}>
    <Icon name="menu" /><span>Menú</span>
  </button>
</nav>

<Dialog id="menu" variant="sheet" label={`Menú de ${storeName}`}>
  <header class="dlg-head">
    <h2>{storeName}</h2>
    <button type="button" class="icon-btn" aria-label="Cerrar menú" onclick={closePanel}>
      <Icon name="close" />
    </button>
  </header>
  <div class="dlg-body">
    <ul class="menu-list">
      {#each nav as link}
        <li>
          <a href={urls.resolve(link.href)} onclick={closePanel}>
            <span>{link.label}</span><Icon name="right" size={16} />
          </a>
        </li>
      {/each}
    </ul>
  </div>
  <footer class="dlg-foot">
    <a class="btn btn--block" href={whatsappUrl} target="_blank" rel="noopener">
      <Icon name="chat" size={18} /> Escribir por WhatsApp
    </a>
  </footer>
</Dialog>
