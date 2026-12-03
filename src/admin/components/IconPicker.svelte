<script lang="ts">
  /**
   * Selector de iconos con miniaturas clickables (en vez de una lista de nombres).
   * Muestra primero los iconos básicos y luego la biblioteca SVG que sube el super admin (valor `lib:<slug>`).
   */
  import Icon from '../../components/Icon.svelte';
  import { libSlug, isLibIcon, type LibraryIcon } from '../../lib/svg.ts';

  let {
    value,
    onpick,
    builtin,
    library = [],
    label = 'Icono',
    allowNone = false,
    noneLabel = 'Por defecto',
    idBase = 'ip',
  }: {
    value: string;
    onpick: (v: string) => void;
    builtin: [string, string][];
    library?: LibraryIcon[];
    label?: string;
    allowNone?: boolean;
    noneLabel?: string;
    idBase?: string;
  } = $props();

  let open = $state(false);
  let root: HTMLElement | undefined = $state();
  let trigger: HTMLButtonElement | undefined = $state();

  const svgOf = (v: string) => (isLibIcon(v) ? library.find((i) => i.slug === libSlug(v))?.svg : undefined);
  const nameOf = (v: string) =>
    !v ? noneLabel : isLibIcon(v) ? library.find((i) => i.slug === libSlug(v))?.name ?? 'Icono borrado' : builtin.find(([id]) => id === v)?.[1] ?? v;
  const iconName = (v: string) => (!v || isLibIcon(v) ? 'grid' : v);

  function pick(v: string) {
    onpick(v);
    open = false;
    trigger?.focus();
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) { e.stopPropagation(); open = false; trigger?.focus(); }
  }
  function onDoc(e: MouseEvent) {
    if (open && root && !root.contains(e.target as Node)) open = false;
  }
  $effect(() => {
    if (!open) return;
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  });
</script>

<div class="ip" bind:this={root} onkeydown={onKey} role="presentation">
  <button
    type="button" class="ip-trigger" bind:this={trigger}
    aria-haspopup="dialog" aria-expanded={open} aria-controls={`${idBase}-pop`}
    onclick={() => (open = !open)}
  >
    <span class="ip-thumb"><Icon name={iconName(value)} svg={svgOf(value)} size={22} /></span>
    <span class="ip-name">{nameOf(value)}</span>
    <span aria-hidden="true">▾</span>
  </button>

  {#if open}
    <div class="ip-pop" id={`${idBase}-pop`} role="dialog" aria-label={label}>
      {#if allowNone}
        <button type="button" class="ip-none" aria-pressed={!value} onclick={() => pick('')}>{noneLabel}</button>
      {/if}
      <p class="ip-group">Básicos</p>
      <div class="ip-grid">
        {#each builtin as [id, name] (id)}
          <button type="button" class="ip-cell" aria-label={name} title={name} aria-pressed={value === id} onclick={() => pick(id)}>
            <Icon name={id} size={22} />
          </button>
        {/each}
      </div>
      {#if library.length}
        <p class="ip-group">Biblioteca</p>
        <div class="ip-grid">
          {#each library as ic (ic.slug)}
            <button type="button" class="ip-cell" aria-label={ic.name} title={ic.name} aria-pressed={value === `lib:${ic.slug}`} onclick={() => pick(`lib:${ic.slug}`)}>
              <Icon name="grid" svg={ic.svg} size={22} />
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .ip { position: relative; display: inline-block; max-width: 100%; }
  .ip-trigger { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 4px 10px; border: 1px solid var(--a-field); border-radius: var(--a-r); background: var(--a-surface); color: var(--a-text); font: inherit; cursor: pointer; }
  .ip-thumb { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: var(--a-bg); }
  .ip-name { max-width: 12ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .875rem; }
  .ip-pop { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; width: min(320px, 86vw); max-height: 320px; overflow: auto; padding: 10px; border: 1px solid var(--a-line); border-radius: var(--a-r); background: var(--a-surface); box-shadow: 0 8px 24px rgb(0 0 0 / .18); }
  .ip-group { margin: 6px 0 4px; font-size: .75rem; font-weight: 600; color: var(--a-muted); text-transform: uppercase; letter-spacing: .04em; }
  .ip-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 6px; }
  .ip-cell { display: grid; place-items: center; aspect-ratio: 1; min-height: 44px; border: 1px solid var(--a-line); border-radius: 8px; background: var(--a-bg); color: var(--a-text); cursor: pointer; }
  .ip-cell:hover { border-color: var(--a-accent); }
  .ip-cell[aria-pressed='true'], .ip-none[aria-pressed='true'] { background: var(--a-accent-soft); border-color: var(--a-accent); outline: 2px solid var(--a-accent); outline-offset: -2px; }
  .ip-none { min-height: 40px; width: 100%; margin-bottom: 4px; border: 1px solid var(--a-line); border-radius: 8px; background: var(--a-bg); color: var(--a-text); font: inherit; cursor: pointer; }
</style>
