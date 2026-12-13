<script lang="ts">
  import Tip from './Tip.svelte';
  /**
   * Opciones del producto (talla, color, sabor…).
   * Dos tipos: «Texto» (botones con palabras) y «Colores» (muestras de color clicables con selector).
   */
  import type { ProductOption } from '../../types.ts';
  import {
    COLOR_PRESETS, MAX_OPTIONS, MAX_VALUES, addValue, addValues, inkFor, isColorOption, recolor, setColorMode,
  } from '../../lib/product-props.ts';
  import Icon from '../../components/Icon.svelte';

  let { options = $bindable([]) }: { options: ProductOption[] } = $props();

  // Texto que se está escribiendo en cada opción (por posición) y muestra elegida en la vista previa.
  let typed = $state<Record<number, string>>({});
  let previewPick = $state<Record<number, number | null>>({});
  // Tipo elegido por la persona (si no, se deduce: con algún color = «Colores»). Así una opción de colores sin colores sigue siendo de colores.
  let colorOn = $state<Record<number, boolean>>({});

  const NAME_HINTS = ['Color', 'Tamaño', 'Sabor', 'Modelo', 'Material', 'Capacidad', 'Talla'];

  function patch(i: number, next: ProductOption) { options = options.map((o, k) => (k === i ? next : o)); }
  function setValues(i: number, values: ProductOption['values']) { patch(i, { ...options[i]!, values }); }
  function addOptionText() { options = [...options, { name: '', values: [] }]; }
  function addOptionColor() { colorOn[options.length] = true; options = [...options, { name: 'Color', values: [{ label: 'Negro', hex: '#111111' }] }]; }
  function removeOption(i: number) {
    options = options.filter((_, k) => k !== i);
    typed = {}; previewPick = {}; colorOn = {};
  }
  function commit(i: number) {
    const t = typed[i] ?? '';
    if (!t.trim()) return;
    setValues(i, addValues(options[i]!.values, t));
    typed[i] = '';
  }
  function onKey(e: KeyboardEvent, i: number) {
    // Enter dentro de un formulario lo enviaría: aquí solo agrega el valor.
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(i); }
    else if (e.key === 'Backspace' && !(typed[i] ?? '') && options[i]!.values.length) {
      setValues(i, options[i]!.values.slice(0, -1));
    }
  }
  const removeValue = (i: number, j: number) => setValues(i, options[i]!.values.filter((_, k) => k !== j));
  const renameValue = (i: number, j: number, label: string) => setValues(i, options[i]!.values.map((v, k) => (k === j ? { ...v, label } : v)));
  const addPreset = (i: number, p: { label: string; hex: string }) => setValues(i, addValue(options[i]!.values, p.label, p.hex));
  const addBlankColor = (i: number) => {
    if (options[i]!.values.length >= MAX_VALUES) return;
    setValues(i, [...options[i]!.values, { label: '', hex: '#808080' }]);
  };
  const hasLabel = (i: number, label: string) => options[i]!.values.some((v) => v.label.trim().toLowerCase() === label.toLowerCase());
</script>

<datalist id="opt-name-hints">{#each NAME_HINTS as n}<option value={n}></option>{/each}</datalist>

<div class="oe">
  {#each options as opt, i (i)}
    {@const colorMode = colorOn[i] ?? isColorOption(opt)}
    <div class="oe-card">
      <div class="row">
        <div class="oe-name">
          <label class="sr-only" for={`oe-name-${i}`}>Nombre de la opción {i + 1}</label>
          <input id={`oe-name-${i}`} type="text" list="opt-name-hints" value={opt.name} maxlength="40"
            oninput={(e) => patch(i, { ...options[i]!, name: e.currentTarget.value })} placeholder="Ej: Color, Sabor, Tamaño…" />
        </div>
        <div class="oe-seg" role="group" aria-label="Tipo de opción">
          <button type="button" aria-pressed={!colorMode} onclick={() => { colorOn[i] = false; if (colorMode) patch(i, setColorMode(opt, false)); }}>Texto</button>
          <button type="button" aria-pressed={colorMode} onclick={() => { colorOn[i] = true; if (!colorMode) patch(i, setColorMode(opt, true)); }}>Colores</button>
        </div>
        <button type="button" class="btn danger sm" onclick={() => removeOption(i)} aria-label={`Quitar la opción ${opt.name || i + 1}`}>Quitar</button>
      </div>

      {#if colorMode}
        <ul class="oe-colors" aria-label={`Colores de ${opt.name || 'la opción'}`}>
          {#each opt.values as v, j (j)}
            <li class="oe-color">
              <label class="oe-pick" style={`--sw:${v.hex ?? '#808080'}`}>
                <span class="sr-only">Color de {v.label || 'la muestra'}</span>
                <input type="color" value={v.hex ?? '#808080'} oninput={(e) => setValues(i, recolor(opt.values, j, e.currentTarget.value))} />
              </label>
              <input type="text" class="oe-color-name" aria-label={`Nombre del color ${j + 1}`} value={v.label} maxlength="40" placeholder="Nombre"
                oninput={(e) => renameValue(i, j, e.currentTarget.value)}
                onkeydown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
              <button type="button" class="oe-x" aria-label={`Quitar ${v.label || 'este color'}`} onclick={() => removeValue(i, j)}><Icon name="close" size={14} /></button>
            </li>
          {/each}
        </ul>
        <div class="oe-presets" role="group" aria-label="Colores rápidos">
          <span class="hint">Colores rápidos:</span>
          {#each COLOR_PRESETS as p}
            <button type="button" class="oe-dot" style={`--sw:${p.hex}`} title={p.label} aria-label={`Añadir ${p.label}`}
              disabled={hasLabel(i, p.label) || opt.values.length >= MAX_VALUES} onclick={() => addPreset(i, p)}></button>
          {/each}
          <button type="button" class="btn ghost sm" disabled={opt.values.length >= MAX_VALUES} onclick={() => addBlankColor(i)}>+ Otro color</button>
        </div>
      {:else}
        <div class="oe-chips">
          {#each opt.values as v, j (j)}
            <span class="oe-chip">{v.label}<button type="button" aria-label={`Quitar ${v.label}`} onclick={() => removeValue(i, j)}><Icon name="close" size={12} /></button></span>
          {/each}
          <input type="text" class="oe-add" aria-label={`Añadir valores a ${opt.name || 'la opción'}`} bind:value={typed[i]}
            placeholder={opt.values.length ? 'Añadir otro…' : 'S, M, L (Enter o coma para añadir)'}
            onkeydown={(e) => onKey(e, i)} onblur={() => commit(i)}
            disabled={opt.values.length >= MAX_VALUES} />
        </div>
      {/if}

      {#if opt.values.some((v) => v.label.trim())}
        <div class="oe-preview">
          <span class="hint">Así lo verá el cliente (toca para probar):</span>
          <div class="oe-pv-row">
            {#each opt.values.filter((v) => v.label.trim()) as v, j (j)}
              {@const on = previewPick[i] === j}
              {#if v.hex}
                <button type="button" class="oe-sw" style={`--sw:${v.hex};--ink:${inkFor(v.hex)}`} aria-pressed={on} title={v.label} aria-label={`${opt.name || 'Opción'} ${v.label}`}
                  onclick={() => (previewPick[i] = on ? null : j)}>{#if on}<Icon name="check" size={16} />{/if}</button>
              {:else}
                <button type="button" class="oe-opt" aria-pressed={on} onclick={() => (previewPick[i] = on ? null : j)}>{v.label}</button>
              {/if}
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/each}

  {#if options.length < MAX_OPTIONS}
    <div class="row">
      <button type="button" class="btn ghost sm" onclick={addOptionText}>+ Añadir opción</button>
      <button type="button" class="btn ghost sm" onclick={addOptionColor}>+ Añadir colores</button>
    </div>
  {/if}
  <p class="small muted" style="margin:8px 0 0">Opcional. <Tip text="Si el producto no tiene opciones, no hace falta nada aquí. Los colores se muestran como muestras redondas en la tienda." label="Ayuda: opciones" /></p>
</div>
