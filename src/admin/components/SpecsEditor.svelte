<script lang="ts">
  import Tip from './Tip.svelte';
  /**
   * Propiedades del producto (nombre + valor), como las «propiedades» de Obsidian pero gráficas.
   * La columna del nombre va resaltada, igual que en la ficha pública.
   */
  import { tick } from 'svelte';
  import { MAX_SPECS, SPEC_SUGGESTIONS, type Spec } from '../../lib/product-props.ts';
  import Icon from '../../components/Icon.svelte';

  let { specs = $bindable([]) }: { specs: Spec[] } = $props();
  let box: HTMLDivElement | undefined = $state();

  const used = (label: string) => specs.some((s) => s.label.trim().toLowerCase() === label.toLowerCase());
  const suggestions = $derived(SPEC_SUGGESTIONS.filter((s) => !used(s)).slice(0, 8));

  async function add(label = '', focus: 'name' | 'value' = 'name') {
    if (specs.length >= MAX_SPECS) return;
    specs = [...specs, { label, value: '' }];
    await tick();
    const rows = box?.querySelectorAll<HTMLInputElement>(focus === 'name' ? '.se-name' : '.se-value');
    rows?.[rows.length - 1]?.focus();
  }
  const set = (i: number, k: keyof Spec, v: string) => { specs = specs.map((s, n) => (n === i ? { ...s, [k]: v } : s)); };
  const remove = (i: number) => { specs = specs.filter((_, n) => n !== i); };
  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= specs.length) return;
    const next = [...specs];
    [next[i], next[j]] = [next[j]!, next[i]!];
    specs = next;
  }
</script>

<datalist id="spec-hints">{#each SPEC_SUGGESTIONS as n}<option value={n}></option>{/each}</datalist>

<div class="se" bind:this={box}>
  {#if specs.length}
    <div class="se-table" role="group" aria-label="Propiedades del producto">
      {#each specs as s, i (i)}
        <div class="se-row">
          <span class="se-key"><span class="sr-only">Nombre de la propiedad {i + 1}</span>
            <input class="se-name" type="text" list="spec-hints" value={s.label} maxlength="40" placeholder="Propiedad"
              oninput={(e) => set(i, 'label', e.currentTarget.value)}
              onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget.closest('.se-row')?.querySelector('.se-value') as HTMLInputElement | null)?.focus(); } }} />
          </span>
          <span class="se-val"><span class="sr-only">Valor de {s.label || 'la propiedad'}</span>
            <input class="se-value" type="text" value={s.value} maxlength="160" placeholder="Valor"
              oninput={(e) => set(i, 'value', e.currentTarget.value)}
              onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (i === specs.length - 1) void add(); } }} />
          </span>
          <span class="se-tools">
            <button type="button" aria-label={`Subir ${s.label || 'propiedad'}`} disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Bajar ${s.label || 'propiedad'}`} disabled={i === specs.length - 1} onclick={() => move(i, 1)}>↓</button>
            <button type="button" aria-label={`Quitar ${s.label || 'propiedad'}`} onclick={() => remove(i)}><Icon name="close" size={14} /></button>
          </span>
        </div>
      {/each}
    </div>
  {:else}
    <p class="small muted" style="margin-top:0">Opcional. <Tip text="Datos fijos que se ven en una tabla en la ficha: material, medidas, peso, garantía…" label="Ayuda: propiedades" /></p>
  {/if}

  {#if specs.length < MAX_SPECS}
    <div class="se-add">
      <button type="button" class="btn ghost sm" onclick={() => add()}>+ Añadir propiedad</button>
      {#each suggestions as n}
        <button type="button" class="se-sug" onclick={() => add(n, 'value')}>+ {n}</button>
      {/each}
    </div>
  {/if}
</div>
