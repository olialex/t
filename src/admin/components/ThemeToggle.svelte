<script lang="ts">
  /** Cambia el tema del panel. `compact`: un solo botón redondo (claro ↔ oscuro) para la barra superior en móvil. */
  import { theme, setTheme, type Theme } from '../theme.ts';
  import Icon from '../../components/Icon.svelte';

  let { compact = false }: { compact?: boolean } = $props();

  const OPTIONS: { id: Theme; label: string; icon: string }[] = [
    { id: 'auto', label: 'Auto', icon: 'gear' },
    { id: 'light', label: 'Claro', icon: 'sun' },
    { id: 'dark', label: 'Oscuro', icon: 'moon' },
  ];
  // «Oscuro» real en este momento (si está en auto, lo decide el dispositivo).
  const isDark = () => $theme === 'dark' || ($theme === 'auto' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);
</script>

{#if compact}
  <button type="button" class="btn ghost sm icon theme-btn" aria-label={isDark() ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'} onclick={() => setTheme(isDark() ? 'light' : 'dark')}>
    <Icon name={isDark() ? 'sun' : 'moon'} size={18} />
  </button>
{:else}
  <div class="theme-seg" role="group" aria-label="Tema del panel">
    {#each OPTIONS as o}
      <button type="button" aria-pressed={$theme === o.id} title={`Tema ${o.label.toLowerCase()}`} onclick={() => setTheme(o.id)}>
        <Icon name={o.icon} size={15} /><span>{o.label}</span>
      </button>
    {/each}
  </div>
{/if}
