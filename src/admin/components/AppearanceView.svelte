<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { onMount, tick, untrack } from 'svelte';
  import type { SectionKey, StoreConfig } from '../../types.ts';
  import { PREVIEW_SOURCE } from '../../lib/preview-bridge.ts';
  import { can, sanitizeConfig } from '../../lib/plans.ts';
  import {
    BG_TONES, CARD_STYLES, THEME_PRESETS, accessibleAccent, cardStyleOf, cleanHex, normalizeBgTone,
    normalizePreset, paletteFor,
  } from '../../lib/theme.ts';
  import { SYSTEM_FONT_OPTIONS } from '../../lib/fonts.ts';
  import { config, fontLibrary, iconLibrary, saveConfig, session, tenant } from '../state.ts';
  import Icon from '../../components/Icon.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import SectionSettings from './SectionSettings.svelte';
  import SocialsEditor from './SocialsEditor.svelte';
  import SaveBar from './SaveBar.svelte';
  import { makeUrls, storeBase } from '../../lib/urls.ts';
  import { stableJson } from '../../lib/sync/held.ts';

  const clone = <T,>(v: T): T => deepClone($state.snapshot(v)) as T;
  let draft = $state<StoreConfig>(clone($config!));
  let busy = $state(false);
  let device = $state<'desktop' | 'mobile'>('desktop');
  // Vista amplia: la vista previa ocupa todo el ancho y los ajustes pasan a un panel flotante (que se puede ocultar).
  let wide = $state(false);
  let panelOpen = $state(true);
  // La tienda se dibuja a su ancho real (1280 px en escritorio, 390 en móvil) y se reduce para caber: así «Escritorio» se ve como escritorio.
  let boxW = $state(0);
  const virtualW = $derived(device === 'mobile' ? 390 : 1280);
  const scale = $derived(boxW > 0 ? Math.min(1, boxW / virtualW) : 1);
  let vh = $state(800);
  // Alto visible de la vista previa: casi toda la pantalla; dentro del iframe se compensa la reducción.
  const boxH = $derived(Math.max(380, Math.min(vh - 190, 900)));
  const frameH = $derived(Math.round(boxH / scale));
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
    frame.contentWindow.postMessage(
      {
        source: PREVIEW_SOURCE,
        type: 'config',
        config: clone(effective),
        icons: Object.fromEntries($iconLibrary.map((i) => [i.slug, i.svg])),
        fonts: clone($fontLibrary),
      },
      location.origin,
    );
  }
  $effect(() => {
    void stableJson(effective); // dependencia profunda
    void $fontLibrary;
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
  const activePreset = $derived(normalizePreset(draft.theme.preset));
  const activeTone = $derived(normalizeBgTone(draft.theme.bgTone));
  const toneOptions = $derived(BG_TONES[activePreset]);
  const currentPalette = $derived(paletteFor(activePreset, activeTone));
  const fallbackFontId = $derived(
    draft.theme.font === 'serif' ? 'system-serif' : draft.theme.font === 'rounded' ? 'system-rounded' : 'system-sans',
  );
  const headingFontValue = $derived(draft.theme.headingFont ?? fallbackFontId);
  const bodyFontValue = $derived(draft.theme.bodyFont ?? fallbackFontId);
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

<svelte:window bind:innerHeight={vh} />

<div class="studio" class:wide class:panel-hidden={wide && !panelOpen}>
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
          <div class="field">
            <span class="label" id="l-preset">Estilo</span>
            <div class="pill-tabs" role="group" aria-labelledby="l-preset">
              {#each THEME_PRESETS as p (p.id)}
                <button
                  type="button"
                  class="pill"
                  aria-pressed={activePreset === p.id}
                  onclick={() => {
                    draft.theme.preset = p.id;
                    draft.theme.bgTone = normalizeBgTone(draft.theme.bgTone);
                  }}
                >
                  {p.label}
                </button>
              {/each}
            </div>
          </div>

          <div class="field">
            <span class="label" id="l-bgtone">Fondo ({activePreset === 'dark' ? 'negro a gris oscuro' : 'blanco a gris claro'})</span>
            <div class="tone-grid" role="group" aria-labelledby="l-bgtone">
              {#each toneOptions as tone (tone.id)}
                <button
                  type="button"
                  class="tone-card"
                  aria-pressed={activeTone === tone.id}
                  onclick={() => (draft.theme.bgTone = tone.id)}
                >
                  <span class="tone-swatch" style:background={tone.bg} style:border-color={tone.line}>
                    <span class="tone-chip" style:background={tone.surface}></span>
                  </span>
                  <span>{tone.label}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="field">
            <span class="label">Colores de la página</span>
            <div class="color-grid">
              <div class="color-row">
                <label for="t-sec">Color secundario</label>
                <div class="row" style="gap:6px">
                  <input
                    id="t-sec"
                    type="color"
                    value={cleanHex(draft.theme.secondaryColor) ?? cleanHex(draft.theme.accent) ?? '#2F6F5E'}
                    oninput={(e) => (draft.theme.secondaryColor = e.currentTarget.value.toUpperCase())}
                  />
                  {#if cleanHex(draft.theme.secondaryColor)}
                    <button type="button" class="btn ghost sm" onclick={() => { delete draft.theme.secondaryColor; }}>Auto</button>
                  {:else}
                    <span class="hint">Auto</span>
                  {/if}
                </div>
              </div>
              <div class="color-row">
                <label for="t-head">Color de títulos</label>
                <div class="row" style="gap:6px">
                  <input
                    id="t-head"
                    type="color"
                    value={cleanHex(draft.theme.headingColor) ?? currentPalette.text}
                    oninput={(e) => (draft.theme.headingColor = e.currentTarget.value.toUpperCase())}
                  />
                  {#if cleanHex(draft.theme.headingColor)}
                    <button type="button" class="btn ghost sm" onclick={() => { delete draft.theme.headingColor; }}>Auto</button>
                  {:else}
                    <span class="hint">Auto</span>
                  {/if}
                </div>
              </div>
              <div class="color-row">
                <label for="t-hdr">Barra superior</label>
                <div class="row" style="gap:6px">
                  <input
                    id="t-hdr"
                    type="color"
                    value={cleanHex(draft.theme.headerBg) ?? currentPalette.bg}
                    oninput={(e) => (draft.theme.headerBg = e.currentTarget.value.toUpperCase())}
                  />
                  {#if cleanHex(draft.theme.headerBg)}
                    <button type="button" class="btn ghost sm" onclick={() => { delete draft.theme.headerBg; }}>Fondo</button>
                  {:else}
                    <span class="hint">Fondo</span>
                  {/if}
                </div>
              </div>
            </div>
          </div>

          <div class="cols2">
            <div class="field">
              <label for="t-hfont">Fuente para títulos</label>
              <select
                id="t-hfont"
                value={headingFontValue}
                onchange={(e) => (draft.theme.headingFont = e.currentTarget.value)}
              >
                <optgroup label="Sistema">
                  {#each SYSTEM_FONT_OPTIONS as opt (opt.id)}
                    <option value={opt.id}>{opt.label}</option>
                  {/each}
                </optgroup>
                {#if $fontLibrary.length}
                  <optgroup label="Fuentes de la plataforma">
                    {#each $fontLibrary as f (f.id)}
                      <option value={f.id}>{f.name}</option>
                    {/each}
                  </optgroup>
                {/if}
              </select>
            </div>
            <div class="field">
              <label for="t-bfont">Fuente para texto normal</label>
              <select
                id="t-bfont"
                value={bodyFontValue}
                onchange={(e) => (draft.theme.bodyFont = e.currentTarget.value)}
              >
                <optgroup label="Sistema">
                  {#each SYSTEM_FONT_OPTIONS as opt (opt.id)}
                    <option value={opt.id}>{opt.label}</option>
                  {/each}
                </optgroup>
                {#if $fontLibrary.length}
                  <optgroup label="Fuentes de la plataforma">
                    {#each $fontLibrary as f (f.id)}
                      <option value={f.id}>{f.name}</option>
                    {/each}
                  </optgroup>
                {/if}
              </select>
            </div>
          </div>
          <p class="hint" style="margin:-6px 0 14px">Máximo 2 fuentes por página (una para títulos y otra para texto normal). El catálogo se carga en Superadmin.</p>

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
          <h3 style="margin:14px 0 6px">Redes sociales del pie</h3>
          <label class="switch"><input type="checkbox" checked={draft.footer.sameAsAbout !== false} onchange={(e) => (draft.footer.sameAsAbout = e.currentTarget.checked)} />Usar las mismas redes de «Sobre nosotros»</label>
          {#if draft.footer.sameAsAbout !== false}
            <p class="small muted" style="margin:6px 0 8px">Lo que cambies aquí también cambia en «Sobre nosotros» y viceversa.</p>
            <SocialsEditor socials={draft.about.socials ?? []} idBase="ft-about" onchange={(v) => (draft.about.socials = v)} />
          {:else}
            <p class="small muted" style="margin:6px 0 8px">Estas redes solo salen en el pie de página.</p>
            <SocialsEditor socials={draft.footer.socials ?? []} idBase="ft-own" onchange={(v) => (draft.footer.socials = v)} />
          {/if}
        </fieldset>
      </div>
    </details>
    {/if}
  </div>

  <aside class="preview" aria-label="Vista previa de la tienda">
    <div class="row between" style="margin-bottom:8px">
      <h2>Vista previa en vivo</h2>
      <div class="row" style="gap:8px">
      <button type="button" class="btn ghost sm hide-narrow" aria-pressed={wide} onclick={() => { wide = !wide; panelOpen = true; }}>{wide ? 'Vista dividida' : 'Vista amplia'}</button>
      {#if wide}<button type="button" class="btn ghost sm hide-narrow" aria-pressed={panelOpen} onclick={() => (panelOpen = !panelOpen)}>{panelOpen ? 'Ocultar ajustes' : 'Mostrar ajustes'}</button>{/if}
      <div class="pill-tabs" role="group" aria-label="Dispositivo">
        <button type="button" class="pill" aria-pressed={device === 'desktop'} onclick={() => (device = 'desktop')}>Escritorio</button>
        <button type="button" class="pill" aria-pressed={device === 'mobile'} onclick={() => (device = 'mobile')}>Móvil</button>
      </div>
      </div>
    </div>
    <div class="frame-wrap" class:mobile={device === 'mobile'} bind:clientWidth={boxW}>
      <div class="frame-box" style={`width:${virtualW * scale}px;height:${boxH}px`}>
        <iframe bind:this={frame} class="frame" title="Vista previa de tu tienda" src={previewSrc} onload={() => post()}
          style={`width:${virtualW}px;height:${frameH}px;transform:scale(${scale})`}></iframe>
      </div>
    </div>
    <p class="small muted">Los cambios se ven aquí al instante. Se publican en tu tienda cuando pulsas “Publicar”.</p>
  </aside>
</div>

<SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
