<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { onMount, tick, untrack } from 'svelte';
  import type { SectionKey, StoreConfig } from '../../types.ts';
  import { PREVIEW_SOURCE } from '../../lib/preview-bridge.ts';
  import { can, sanitizeConfig } from '../../lib/plans.ts';
  import { CARD_STYLES, accessibleAccent, cardStyleOf } from '../../lib/theme.ts';
  import { config, iconLibrary, saveConfig, session, tenant } from '../state.ts';
  import Icon from '../../components/Icon.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import SectionSettings from './SectionSettings.svelte';
  import SaveBar from './SaveBar.svelte';
  import { makeUrls, storeBase } from '../../lib/urls.ts';
  import { stableJson } from '../../lib/sync/held.ts';

  const clone = <T,>(v: T): T => deepClone($state.snapshot(v)) as T;
  let draft = $state<StoreConfig>(clone($config!));
  let busy = $state(false);
  let device = $state<'desktop' | 'mobile'>('desktop');
  let frame: HTMLIFrameElement | undefined = $state();
  let ready = $state(false);
  // La tienda del comercio, en modo vista previa (/<cliente>?preview=1)
  const previewSrc = `${makeUrls(storeBase($config!.slug)).home()}?preview=1`;

  const premium = $derived(can($session!, $tenant!.plan, 'appearance_detail'));
  // Lo que realmente se publicaría (según rol y plan). La vista previa muestra exactamente esto.
  const effective = $derived(sanitizeConfig(clone(draft), $config!, $session!, $tenant!.plan));
  const dirty = $derived(stableJson(effective) !== stableJson($config));

  const reset = () => (draft = clone($config!));
  // Tras publicar, el servidor puede devolver la configuración «normalizada» (valores por defecto, orden…). Si la persona
  // no volvió a editar, se adopta esa versión; así «Publicar» no reaparece.
  let published: string | null = null;
  $effect(() => {
    void $config;
    untrack(() => {
      if (!dirty || (published !== null && stableJson(effective) === published)) { reset(); published = null; }
    });
  });

  // ---- Vista previa en vivo: se envía la configuración al iframe en cuanto cambia (sin ir al servidor) ----
  let raf = 0;
  function post() {
    if (!ready || !frame?.contentWindow) return;
    frame.contentWindow.postMessage({ source: PREVIEW_SOURCE, type: 'config', config: clone(effective), icons: Object.fromEntries($iconLibrary.map((i) => [i.slug, i.svg])) }, location.origin);
  }
  $effect(() => {
    void stableJson(effective); // dependencia profunda
    void ready;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(post);
  });
  onMount(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame?.contentWindow) return;
      if (e.data?.source === PREVIEW_SOURCE && e.data.type === 'ready') { ready = true; post(); }
    };
    addEventListener('message', onMsg);
    return () => { removeEventListener('message', onMsg); cancelAnimationFrame(raf); };
  });

  async function save() {
    busy = true;
    const saved = await saveConfig(clone(draft));
    busy = false;
    if (saved) { reset(); published = stableJson(effective); }
  }

  // ---- Utilidades de formulario ----
  const SWATCHES = ['#4F46E5', '#0F766E', '#B45309', '#BE123C', '#1D4ED8', '#15803D', '#7C3AED', '#18181B'];
  const accessible = $derived(accessibleAccent(draft.theme.accent));
  const adjusted = $derived(accessible.toLowerCase() !== draft.theme.accent.toLowerCase());
  const SECTION_LABEL: Record<SectionKey, string> = {
    hero: 'Portada', banner: 'Banner promocional', categories: 'Categorías', collections: 'Colecciones',
    catalog: 'Catálogo de productos', highlights: 'Ventajas', testimonials: 'Opiniones', about: 'Sobre nosotros',
  };
  const ALL = Object.keys(SECTION_LABEL) as SectionKey[];
  const hidden = $derived(ALL.filter((k) => !draft.sections.includes(k)));
  function move(key: SectionKey, d: number) {
    const i = draft.sections.indexOf(key);
    const j = i + d;
    if (i < 0 || j < 0 || j >= draft.sections.length) return;
    const next = [...draft.sections];
    [next[i], next[j]] = [next[j]!, next[i]!];
    draft.sections = next;
  }
  // ---- Configuración de una sección (se abre con el engranaje) ----
  let editing = $state<SectionKey | null>(null);
  let editorEl: HTMLElement | undefined = $state();
  async function openSection(key: SectionKey) {
    editing = key;
    await tick();
    editorEl?.scrollIntoView({ block: 'start' });
    frame?.contentWindow?.postMessage({ source: PREVIEW_SOURCE, type: 'focus', section: key }, location.origin);
  }
  // Mostrar u ocultar una sección (todos los planes). El banner además se enciende o apaga.
  function toggleSection(key: SectionKey) {
    const show = !draft.sections.includes(key);
    draft.sections = show ? [...draft.sections, key] : draft.sections.filter((k) => k !== key);
    if (key === 'banner') draft.banner.enabled = show;
    if (!show && editing === key) editing = null;
  }
</script>

<div class="studio">
  <div class="editor" bind:this={editorEl}>
    {#if editing}
      <SectionSettings bind:draft section={editing} label={SECTION_LABEL[editing]} {premium} onback={() => (editing = null)} />
    {:else}
    {#if !premium}
      <div class="locked-note" role="note">
        <span aria-hidden="true">★</span>
        <span>Tu plan <b>Básico</b> incluye marca, portada, banner y mostrar u ocultar secciones. Lo que sale con ★ es del plan <b>Premium</b>: se ve pero no se puede cambiar. Pide el cambio de plan al administrador de la plataforma.</span>
      </div>
    {/if}

    <details class="acc" open>
      <summary>Marca</summary>
      <div class="acc-body">
        <div class="field"><label for="b-name">Nombre de la tienda</label><input id="b-name" type="text" bind:value={draft.name} /></div>
        <div class="field"><label for="b-tag">Frase corta <span class="muted">(opcional)</span></label><input id="b-tag" type="text" bind:value={draft.tagline} /></div>
        <div class="field"><span class="label">Logo</span>
          <ImageUploader kind="brand" max={1} altBase={draft.name} bind:images={() => (draft.logo ? [draft.logo] : []), (v) => (draft.logo = v[v.length - 1])} />
        </div>
        <div class="field">
          <span class="label" id="l-accent">Color principal</span>
          <div class="row">
            <input type="color" aria-labelledby="l-accent" bind:value={draft.theme.accent} />
            <div class="swatches">
              {#each SWATCHES as c}<button type="button" class="swatch" style:background={c} aria-label={`Usar color ${c}`} aria-pressed={draft.theme.accent.toLowerCase() === c.toLowerCase()} onclick={() => (draft.theme.accent = c)}></button>{/each}
            </div>
          </div>
          {#if adjusted}<span class="hint">Para que el texto se lea bien, en la tienda se usará un tono un poco más oscuro ({accessible}).</span>{/if}
        </div>
      </div>
    </details>

    <details class="acc">
      <summary><span>Diseño general</span>{#if !premium}<span class="chip accent">★ Premium</span>{/if}</summary>
      <div class="acc-body">
        <fieldset disabled={!premium} style="border:0;padding:0;margin:0;min-width:0">
          <div class="cols2">
            <div class="field"><label for="t-pre">Estilo</label>
              <select id="t-pre" bind:value={draft.theme.preset}><option value="minimal">Minimalista claro</option><option value="warm">Cálido</option><option value="night">Oscuro</option></select></div>
            <div class="field"><label for="t-font">Tipografía</label>
              <select id="t-font" bind:value={draft.theme.font}><option value="sans">Moderna (sans)</option><option value="serif">Elegante (serif)</option><option value="rounded">Amigable</option></select></div>
          </div>
          <div class="cols2">
            <div class="field"><label for="t-rad">Esquinas: {draft.theme.radius}px</label><input id="t-rad" type="range" min="0" max="28" bind:value={draft.theme.radius} /></div>
            <div class="field"><label for="t-ratio">Fotos de productos</label>
              <select id="t-ratio" bind:value={draft.theme.cardRatio}><option value="1 / 1">Cuadradas</option><option value="4 / 5">Verticales</option></select></div>
          </div>

          <fieldset class="field" style="border:0;padding:0;margin:0;min-width:0">
            <legend class="label">Diseño de las cards</legend>
            <div class="row" style="flex-wrap:wrap;gap:8px">
              {#each CARD_STYLES as style (style.id)}
                <label class="switch" style="align-items:flex-start">
                  <input type="radio" name="card-style" value={style.id} checked={cardStyleOf(draft.theme) === style.id} onchange={() => (draft.theme.cardStyle = style.id)} />
                  <span><b>{style.label}</b><br /><span class="small muted">{style.hint}</span></span>
                </label>
              {/each}
            </div>
          </fieldset>
        </fieldset>
      </div>
    </details>

    <details class="acc" open>
      <summary><span>Secciones de la página</span></summary>
      <div class="acc-body">
        <p class="small muted" style="margin:0 0 8px">Pulsa el engranaje <span aria-hidden="true">⚙</span> de una sección para personalizarla. Lo que ocultes desaparece de la tienda y de esta lista de ajustes.</p>
        <ol class="list" aria-label="Secciones visibles, en el orden de la página">
          {#each draft.sections as key, i (key)}
            <li>
              <span>{SECTION_LABEL[key]}</span>
              <span class="row" style="gap:4px">
                <button type="button" class="btn ghost sm icon" aria-label={`Configurar ${SECTION_LABEL[key]}`} title="Configurar" onclick={() => openSection(key)}><Icon name="gear" size={18} /></button>
                <button type="button" class="btn ghost sm icon" aria-label={`Subir ${SECTION_LABEL[key]}`} title={premium ? 'Subir' : 'Cambiar el orden es del plan Premium'} disabled={!premium || i === 0} onclick={() => move(key, -1)}>↑</button>
                <button type="button" class="btn ghost sm icon" aria-label={`Bajar ${SECTION_LABEL[key]}`} title={premium ? 'Bajar' : 'Cambiar el orden es del plan Premium'} disabled={!premium || i === draft.sections.length - 1} onclick={() => move(key, 1)}>↓</button>
                <button type="button" class="btn ghost sm" onclick={() => toggleSection(key)}>Ocultar</button>
              </span>
            </li>
          {/each}
        </ol>
        {#if draft.sections.length === 0}<p class="small muted">No hay secciones visibles: la página de inicio quedará vacía.</p>{/if}
        {#if hidden.length}
          <p class="small muted" style="margin:10px 0 4px">Ocultas (pulsa para mostrarlas):</p>
          <div class="row" style="flex-wrap:wrap">{#each hidden as key}<button type="button" class="btn ghost sm" onclick={() => toggleSection(key)}>+ {SECTION_LABEL[key]}</button>{/each}</div>
        {/if}
      </div>
    </details>

    <details class="acc">
      <summary><span>Pie de página</span>{#if !premium}<span class="chip accent">★ Premium</span>{/if}</summary>
      <div class="acc-body">
        <fieldset disabled={!premium} style="border:0;padding:0;margin:0;min-width:0">
          <div class="field"><label for="f-text">Texto del pie de página</label><input id="f-text" type="text" bind:value={draft.footer.text} /></div>
        </fieldset>
      </div>
    </details>
    {/if}
  </div>

  <aside class="preview" aria-label="Vista previa de la tienda">
    <div class="row between" style="margin-bottom:8px">
      <h2>Vista previa en vivo</h2>
      <div class="pill-tabs" role="group" aria-label="Dispositivo">
        <button type="button" class="pill" aria-pressed={device === 'desktop'} onclick={() => (device = 'desktop')}>Escritorio</button>
        <button type="button" class="pill" aria-pressed={device === 'mobile'} onclick={() => (device = 'mobile')}>Móvil</button>
      </div>
    </div>
    <div class="frame-wrap" class:mobile={device === 'mobile'}>
      <iframe bind:this={frame} class="frame" title="Vista previa de tu tienda" src={previewSrc} onload={() => post()}></iframe>
    </div>
    <p class="small muted">Los cambios se ven aquí al instante. Se publican en tu tienda cuando pulsas “Publicar”.</p>
  </aside>
</div>

<SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
