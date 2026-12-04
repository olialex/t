<script lang="ts">
  import type { Cta } from '../../types.ts';
  import { categories, collections } from '../state.ts';
  import { buildInternalDestinations, isExternalHref, normalizeExternalHref } from '../../lib/urls.ts';

  let {
    idPrefix,
    labelText,
    destinationLabel = 'Destino del botón',
    cta,
    defaultInternalHref = '/catalogo',
    placeholder = 'Ej: Ver catálogo',
    externalPlaceholder = 'https://ejemplo.com/catalogo',
    optional = false,
    includeWhatsApp = false,
    onchange,
  }: {
    idPrefix: string;
    labelText: string;
    destinationLabel?: string;
    cta: Cta | undefined;
    defaultInternalHref?: string;
    placeholder?: string;
    externalPlaceholder?: string;
    optional?: boolean;
    includeWhatsApp?: boolean;
    onchange: (next: Cta) => void;
  } = $props();

  const internalDestinations = $derived(buildInternalDestinations($categories, $collections, { includeWhatsApp }));
  const internalGroups = ['Páginas', 'Secciones del inicio', 'Categorías', 'Colecciones'] as const;

  const currentLabel = $derived(cta?.label ?? '');
  const currentHref = $derived((cta?.href ?? '').trim() || defaultInternalHref);

  let lastSyncedHref = $state('');
  let mode = $state<'internal' | 'external'>('internal');
  let extInput = $state('');
  let hrefError = $state('');
  let initialized = false;

  $effect(() => {
    const incoming = cta?.href ?? '';
    if (!initialized || incoming !== lastSyncedHref) {
      initialized = true;
      lastSyncedHref = incoming;
      const effective = incoming.trim() || defaultInternalHref;
      const ext = isExternalHref(effective);
      mode = ext ? 'external' : 'internal';
      if (ext) extInput = effective;
      hrefError = '';
    }
  });

  function emit(label: string, href: string) {
    lastSyncedHref = href;
    onchange({ label, href });
  }

  function onLabelInput(nextLabel: string) {
    if (!optional || nextLabel.trim()) {
      const nextHref = mode === 'external'
        ? (isExternalHref(extInput) ? extInput.trim() : currentHref)
        : (isExternalHref(currentHref) ? defaultInternalHref : currentHref);
      emit(nextLabel, nextHref);
    } else {
      emit('', '');
    }
  }

  function switchMode(nextMode: 'internal' | 'external') {
    mode = nextMode;
    hrefError = '';
    if (nextMode === 'internal') {
      if (isExternalHref(currentHref) || !(cta?.href ?? '').trim()) {
        const fallback = internalDestinations[0]?.value ?? defaultInternalHref;
        if (currentLabel.trim() || !optional) emit(currentLabel, fallback);
        else lastSyncedHref = fallback;
      }
    } else if (isExternalHref(currentHref)) {
      extInput = currentHref;
    }
  }

  function pickInternal(val: string) {
    hrefError = '';
    if (currentLabel.trim() || !optional) {
      emit(currentLabel, val);
    } else {
      lastSyncedHref = val;
    }
  }

  function commitExternal() {
    if (optional && !currentLabel.trim() && !extInput.trim()) {
      hrefError = '';
      return;
    }
    const check = normalizeExternalHref(extInput);
    if (!check.ok) {
      hrefError = check.error;
      return;
    }
    hrefError = '';
    extInput = check.href;
    if (currentLabel.trim() || !optional) {
      emit(currentLabel, check.href);
    } else {
      lastSyncedHref = check.href;
    }
  }

  function clearCta() {
    hrefError = '';
    extInput = '';
    mode = 'internal';
    emit('', '');
  }
</script>

<div class="cta-editor">
  <div class="field">
    <div class="row between" style="gap:8px">
      <label for={`${idPrefix}-label`}>{labelText} {#if optional}<span class="muted">(opcional)</span>{/if}</label>
      {#if optional && currentLabel.trim()}
        <button type="button" class="btn ghost sm" onclick={clearCta}>Quitar</button>
      {/if}
    </div>
    <input
      id={`${idPrefix}-label`}
      type="text"
      value={currentLabel}
      {placeholder}
      oninput={(e) => onLabelInput(e.currentTarget.value)}
    />
  </div>

  {#if !optional || currentLabel.trim()}
    <div class="field" style="margin-bottom:0">
      <span class="label" id={`${idPrefix}-dest`}>{destinationLabel}</span>
      <div class="pill-tabs" role="group" aria-labelledby={`${idPrefix}-dest`}>
        <button type="button" class="pill" aria-pressed={mode === 'internal'} onclick={() => switchMode('internal')}>
          Destino interno
        </button>
        <button type="button" class="pill" aria-pressed={mode === 'external'} onclick={() => switchMode('external')}>
          Destino externo (URL)
        </button>
      </div>

      {#if mode === 'internal'}
        {@const selectedValue = !isExternalHref(currentHref) ? currentHref : (internalDestinations[0]?.value ?? defaultInternalHref)}
        {@const currentInList = internalDestinations.some((d) => d.value === selectedValue)}
        <label class="sr-only" for={`${idPrefix}-href`}>Elige una página o sección de la tienda</label>
        <select id={`${idPrefix}-href`} value={selectedValue} onchange={(e) => pickInternal(e.currentTarget.value)}>
          {#if !currentInList && selectedValue}
            <option value={selectedValue}>Actual ({selectedValue})</option>
          {/if}
          {#each internalGroups as group (group)}
            {@const items = internalDestinations.filter((d) => d.group === group)}
            {#if items.length}
              <optgroup label={group}>
                {#each items as item (item.value)}
                  <option value={item.value}>{item.label}</option>
                {/each}
              </optgroup>
            {/if}
          {/each}
        </select>
      {:else}
        <label class="sr-only" for={`${idPrefix}-href`}>URL externa del botón</label>
        <input
          id={`${idPrefix}-href`}
          type="url"
          bind:value={extInput}
          placeholder={externalPlaceholder}
          oninput={() => { if (hrefError) hrefError = ''; }}
          onblur={commitExternal}
          onchange={commitExternal}
        />
        {#if hrefError}
          <span class="err">{hrefError}</span>
        {:else}
          <span class="hint">Se abrirá en una pestaña nueva con enlace externo seguro (https://).</span>
        {/if}
      {/if}
    </div>
  {:else}
    <p class="hint" style="margin:0">Escribe un texto para activar este botón y elegir su destino.</p>
  {/if}
</div>
