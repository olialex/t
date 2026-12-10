<script lang="ts">
  /**
   * Configuración de UNA sección de la página de inicio (se abre con el engranaje de «Secciones de la página»).
   * Cambia el borrador de Apariencia: la vista previa lo muestra al instante y se publica con «Publicar».
   * Solo existen aquí las secciones que están visibles: lo oculto no ocupa lugar en el editor.
   */
  import type { Cta, HeroSlide, SectionKey, StoreConfig } from '../../types.ts';
  import Icon from '../../components/Icon.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import IconPicker from './IconPicker.svelte';
  import CtaEditor from './CtaEditor.svelte';
  import { categories, collections, iconLibrary } from '../state.ts';
  import { MAX_SOCIALS, NETWORKS, guessNetwork, normalizeSocialHref } from '../../lib/socials.ts';
  import {
    HERO_MAX_SLIDES,
    HERO_SLIDE_STYLES,
    HERO_SLIDE_TONES,
    resolveHeroSlides,
    syncHeroRootFromSlides,
  } from '../../lib/hero.ts';
  import { cleanHex } from '../../lib/theme.ts';
  import { buildInternalDestinations, isExternalHref, normalizeExternalHref } from '../../lib/urls.ts';
  import { normalizeMerchandising } from '../../lib/merchandising.ts';

  let { draft = $bindable(), section, label, premium, onback, onheroslide }: {
    draft: StoreConfig;
    section: SectionKey;
    label: string;
    premium: boolean;
    onback: () => void;
    onheroslide?: (index: number) => void;
  } = $props();

  // ¿Esta sección necesita el plan premium para editarse? (portada, banner y Novedades/Ofertas son del básico)
  const needsPremium = $derived(!['hero', 'banner', 'collections', 'categories'].includes(section));
  const locked = $derived(needsPremium && !premium);

  const ICONS: [string, string][] = [
    ['chat', 'Conversación'], ['truck', 'Envío'], ['shield', 'Garantía'], ['gift', 'Regalo'], ['star', 'Estrella'],
    ['heart', 'Corazón'], ['pin', 'Ubicación'], ['check', 'Visto bueno'], ['sparkles', 'Destacado'], ['tag', 'Etiqueta'],
  ];
  const MAX_ITEMS = 6;
  const NETWORK_ICONS: [string, string][] = NETWORKS.map((n) => [n.key, n.label]);

  // ---- Hero slider (hasta 5 slides personalizables estilo eBay) ----
  const heroSlides = $derived(resolveHeroSlides(draft.hero));
  let heroSlideIdx = $state(0);
  const safeHeroIdx = $derived(Math.max(0, Math.min(heroSlides.length - 1, heroSlideIdx)));
  const activeSlide = $derived(heroSlides[safeHeroIdx]!);
  const mobileHrefVal = $derived((activeSlide.mobileHref ?? '').trim());
  const mobileIsExternal = $derived(isExternalHref(mobileHrefVal));
  const internalDestinations = $derived(buildInternalDestinations($categories, $collections));
  const internalGroups = ['Páginas', 'Secciones del inicio', 'Categorías', 'Colecciones'] as const;

  let mobileCustomErr = $state('');

  function commitSlides(next: HeroSlide[], nextIdx = safeHeroIdx) {
    draft.hero = syncHeroRootFromSlides(draft.hero, next);
    heroSlideIdx = Math.max(0, Math.min(Math.max(0, next.length - 1), nextIdx));
  }

  function selectHeroSlide(idx: number) {
    mobileCustomErr = '';
    heroSlideIdx = Math.max(0, Math.min(heroSlides.length - 1, idx));
    onheroslide?.(heroSlideIdx);
  }

  function updateActiveSlide(patch: Partial<HeroSlide>) {
    const next = heroSlides.map((s, i) => (i === safeHeroIdx ? { ...s, ...patch } : s));
    commitSlides(next, safeHeroIdx);
  }

  function addHeroSlide() {
    if (heroSlides.length >= HERO_MAX_SLIDES) return;
    const baseSlide = activeSlide;
    const n = heroSlides.length + 1;
    const newSlide: HeroSlide = {
      id: `slide-${Date.now().toString(36)}-${n}`,
      style: n % 2 === 0 ? 'editorial' : 'split',
      tone: 'auto',
      badge: 'Destacado',
      title: `Promoción *${n}* de tu tienda`,
      subtitle: 'Personaliza el mensaje, imagen y destino de este slide.',
      description: '',
      image: baseSlide.image,
      primaryCta: { label: 'Ver catálogo', href: '/catalogo' },
    };
    const next = [...heroSlides, newSlide];
    commitSlides(next, next.length - 1);
    onheroslide?.(next.length - 1);
  }

  function removeHeroSlide(idx: number) {
    if (heroSlides.length <= 1) return;
    const next = heroSlides.filter((_, i) => i !== idx);
    const target = Math.max(0, Math.min(next.length - 1, idx));
    commitSlides(next, target);
    onheroslide?.(target);
  }

  function moveHeroSlide(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= heroSlides.length) return;
    const next = [...heroSlides];
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    commitSlides(next, target);
    onheroslide?.(target);
  }

  // ---- Categorías: foto propia o icono de la biblioteca (por categoría) ----
  const parents = $derived($categories.filter((c) => !c.parentId));
  function visual(id: string) { return draft.categoryVisuals?.[id] ?? {}; }
  function setVisual(id: string, patch: { image?: import('../../types.ts').Img | undefined; icon?: string }) {
    const next = { ...(draft.categoryVisuals ?? {}) };
    const merged = { ...visual(id), ...patch };
    if (!merged.image) delete merged.image;
    if (!merged.icon) delete merged.icon;
    if (merged.image || merged.icon) next[id] = merged; else delete next[id];
    draft.categoryVisuals = next;
  }

  // ---- Redes sociales de «Sobre nosotros» ----
  const socials = $derived(draft.about.socials ?? []);
  function addSocial() {
    if (socials.length < MAX_SOCIALS) draft.about.socials = [...socials, { label: '', href: '', network: 'instagram' }];
  }
  function removeSocial(i: number) { draft.about.socials = socials.filter((_, k) => k !== i); }
  function fixSocial(i: number) {
    // Al salir del campo: se arregla el enlace (agrega https://) y, si era «web», se adivina la red.
    const it = socials[i]; if (!it) return;
    const href = normalizeSocialHref(it.href, it.network);
    if (!href) return;
    it.href = href.startsWith('mailto:') || href.startsWith('tel:') ? it.href : href;
    if (!it.network || it.network === 'web') it.network = guessNetwork(href);
  }

  // ---- Colecciones del inicio ----
  const MAX_HOME = 2; // Novedades y Ofertas son automáticas; caben hasta 2 colecciones más.
  const chosen = $derived(draft.home.collectionIds);
  function toggleCollection(id: string) {
    draft.home.collectionIds = chosen.includes(id) ? chosen.filter((x) => x !== id) : chosen.length < MAX_HOME ? [...chosen, id] : chosen;
  }
  function moveCollection(id: string, d: number) {
    const i = chosen.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= chosen.length) return;
    const next = [...chosen];
    [next[i], next[j]] = [next[j]!, next[i]!];
    draft.home.collectionIds = next;
  }

  // ---- Sobre nosotros: botones principal y secundario (estilo portada) ----
  const aboutSecondaryValue: Cta = $derived(
    draft.about.secondaryCta === undefined
      ? { label: 'Conócenos más', href: '/nosotros' }
      : draft.about.secondaryCta,
  );
  function setAboutPrimaryCta(next: Cta) {
    draft.about.cta = next.label.trim() ? next : undefined;
  }
  function setAboutSecondaryCta(next: Cta) {
    draft.about.secondaryCta = next.label.trim() ? next : { label: '', href: '' };
  }
</script>

<div class="section-settings">
  <div class="row" style="gap:8px;align-items:center;margin-bottom:10px">
    <button type="button" class="btn ghost sm" onclick={onback}><Icon name="left" size={16} />Secciones</button>
    <h2 style="margin:0" id="ss-title">{label}</h2>
  </div>

  {#if locked}
    <div class="locked-note" role="note">
      <span aria-hidden="true">★</span>
      <span>Personalizar esta sección es del plan <b>Premium</b>. Puedes ver cómo está ahora, pero no cambiarla.</span>
    </div>
  {/if}

  <fieldset disabled={locked} aria-labelledby="ss-title" style="border:0;padding:0;margin:0;min-width:0">
    {#if section === 'hero'}
      <p class="small muted" style="margin:0 0 10px">
        Configura hasta {HERO_MAX_SLIDES} slides con diseño propio en escritorio (texto a la izquierda e imagen a la derecha) y vista exclusiva 1:1 en móvil.
      </p>

      <div class="row between" style="gap:8px;margin-bottom:10px">
        <div class="pill-tabs" role="tablist" aria-label="Slides de portada">
          {#each heroSlides as slide, i (slide.id)}
            <button
              type="button"
              class="pill"
              role="tab"
              aria-selected={safeHeroIdx === i}
              aria-pressed={safeHeroIdx === i}
              onclick={() => selectHeroSlide(i)}
            >
              Slide {i + 1}
            </button>
          {/each}
        </div>
        <button
          type="button"
          class="btn ghost sm"
          disabled={heroSlides.length >= HERO_MAX_SLIDES}
          onclick={addHeroSlide}
        >
          <Icon name="plus" size={16} />Añadir slide
        </button>
      </div>

      <div class="card" style="margin-bottom:12px">
        <div class="row between" style="gap:8px;margin-bottom:12px">
          <b>Slide {safeHeroIdx + 1} de {heroSlides.length}</b>
          <span class="row" style="gap:4px">
            <button
              type="button"
              class="btn ghost sm icon"
              aria-label="Mover slide antes"
              title="Mover antes"
              disabled={safeHeroIdx === 0}
              onclick={() => moveHeroSlide(safeHeroIdx, -1)}
            >←</button>
            <button
              type="button"
              class="btn ghost sm icon"
              aria-label="Mover slide después"
              title="Mover después"
              disabled={safeHeroIdx >= heroSlides.length - 1}
              onclick={() => moveHeroSlide(safeHeroIdx, 1)}
            >→</button>
            {#if heroSlides.length > 1}
              <button
                type="button"
                class="btn ghost sm"
                aria-label={`Quitar slide ${safeHeroIdx + 1}`}
                onclick={() => removeHeroSlide(safeHeroIdx)}
              >
                <Icon name="trash" size={15} />Quitar
              </button>
            {/if}
          </span>
        </div>

        <fieldset disabled={!premium} style="border:0;padding:0;margin:0 0 14px;min-width:0">
          <div class="field">
            <label for={`hs-style-${safeHeroIdx}`}>Estilo del slide {#if !premium}<span class="chip accent">★ Premium</span>{/if}</label>
            <select
              id={`hs-style-${safeHeroIdx}`}
              value={activeSlide.style}
              onchange={(e) => updateActiveSlide({ style: e.currentTarget.value === 'split' ? 'split' : 'editorial' })}
            >
              {#each HERO_SLIDE_STYLES as st (st.id)}
                <option value={st.id}>{st.label}</option>
              {/each}
            </select>
            <span class="hint">{HERO_SLIDE_STYLES.find((st) => st.id === activeSlide.style)?.hint}</span>
          </div>

          <div class="cols2">
            <div class="field" style="margin-bottom:0">
              <label for={`hs-tone-${safeHeroIdx}`}>Paleta del slide {#if !premium}<span class="chip accent">★ Premium</span>{/if}</label>
              <select
                id={`hs-tone-${safeHeroIdx}`}
                value={activeSlide.tone ?? 'auto'}
                onchange={(e) => updateActiveSlide({ tone: e.currentTarget.value as HeroSlide['tone'] })}
              >
                {#each HERO_SLIDE_TONES as t (t.id)}
                  <option value={t.id}>{t.label}</option>
                {/each}
              </select>
            </div>
            <div class="field" style="margin-bottom:0">
              <label for={`hs-bg-${safeHeroIdx}`}>Color de fondo propio</label>
              <div class="row" style="gap:6px">
                <input
                  id={`hs-bg-${safeHeroIdx}`}
                  type="color"
                  value={cleanHex(activeSlide.bgColor) ?? '#2F6F5E'}
                  oninput={(e) => updateActiveSlide({ bgColor: e.currentTarget.value.toUpperCase() })}
                />
                {#if cleanHex(activeSlide.bgColor)}
                  <button type="button" class="btn ghost sm" onclick={() => updateActiveSlide({ bgColor: undefined })}>Auto</button>
                {:else}
                  <span class="hint">Auto</span>
                {/if}
              </div>
            </div>
          </div>
        </fieldset>

        <div class="field">
          <label for={`hs-badge-${safeHeroIdx}`}>Badge / etiqueta <span class="muted">(opcional)</span></label>
          <input
            id={`hs-badge-${safeHeroIdx}`}
            type="text"
            value={activeSlide.badge ?? ''}
            placeholder="Ej: Nueva temporada"
            oninput={(e) => updateActiveSlide({ badge: e.currentTarget.value })}
          />
        </div>

        <div class="field">
          <label for={`hs-title-${safeHeroIdx}`}>Titular</label>
          <input
            id={`hs-title-${safeHeroIdx}`}
            type="text"
            value={activeSlide.title}
            oninput={(e) => updateActiveSlide({ title: e.currentTarget.value })}
          />
          <span class="hint">Rodea con *asteriscos* lo que quieras resaltar. Ej: Tu estilo, *listo* para llevar.</span>
        </div>

        <div class="field">
          <label for={`hs-sub-${safeHeroIdx}`}>Subtítulo <span class="muted">(opcional)</span></label>
          <input
            id={`hs-sub-${safeHeroIdx}`}
            type="text"
            value={activeSlide.subtitle ?? ''}
            placeholder="Frase de apoyo breve"
            oninput={(e) => updateActiveSlide({ subtitle: e.currentTarget.value })}
          />
        </div>

        <div class="field">
          <label for={`hs-desc-${safeHeroIdx}`}>Descripción breve <span class="muted">(opcional)</span></label>
          <textarea
            id={`hs-desc-${safeHeroIdx}`}
            style="min-height:66px"
            placeholder="Detalle corto sobre esta promoción o colección (solo escritorio)"
            value={activeSlide.description ?? ''}
            oninput={(e) => updateActiveSlide({ description: e.currentTarget.value })}
          ></textarea>
        </div>

        <div class="field">
          <span class="label">Imagen de escritorio</span>
          <ImageUploader
            kind="brand"
            max={2}
            altBase={draft.name}
            bind:images={() => (activeSlide.image?.src ? [activeSlide.image] : []), (v) => {
              if (v.length) updateActiveSlide({ image: v[v.length - 1]! });
            }}
          />
        </div>

        <div class="card" style="margin-bottom:12px;background:var(--a-bg)">
          <CtaEditor
            idPrefix={`h-s${safeHeroIdx}-c1`}
            labelText="Botón principal"
            destinationLabel="Destino del botón principal"
            cta={activeSlide.primaryCta}
            defaultInternalHref="/catalogo"
            onchange={(next) => updateActiveSlide({ primaryCta: next })}
          />
        </div>

        <div class="card" style="margin-bottom:12px;background:var(--a-bg)">
          <CtaEditor
            idPrefix={`h-s${safeHeroIdx}-c2`}
            labelText="Botón secundario"
            destinationLabel="Destino del botón secundario"
            cta={activeSlide.secondaryCta}
            defaultInternalHref="/colecciones"
            placeholder="Ej: Explorar colecciones"
            optional={true}
            onchange={(next) => updateActiveSlide({ secondaryCta: next.label.trim() ? next : undefined })}
          />
        </div>

        <div class="card" style="background:var(--a-bg);border-style:dashed">
          <h3 style="margin:0 0 4px">Vista móvil (1:1 — solo imagen)</h3>
          <p class="small muted" style="margin:0 0 10px">
            En teléfonos este slide pasa a proporción cuadrada 1:1 sin textos ni botones encima: toda la imagen funciona como botón.
          </p>
          <div class="field">
            <span class="label">Imagen exclusiva móvil 1:1 <span class="muted">(opcional, si falta usa la de escritorio)</span></span>
            <ImageUploader
              kind="brand"
              max={1}
              altBase={`${draft.name} móvil`}
              bind:images={() => (activeSlide.mobileImage?.src ? [activeSlide.mobileImage] : []), (v) => {
                updateActiveSlide({ mobileImage: v[v.length - 1] });
              }}
            />
          </div>

          <div class="field" style="margin-bottom:0">
            <label for={`hs-mhref-${safeHeroIdx}`}>Destino al tocar la imagen en móvil</label>
            <select
              id={`hs-mhref-${safeHeroIdx}`}
              value={mobileIsExternal ? '__external__' : mobileHrefVal}
              onchange={(e) => {
                mobileCustomErr = '';
                const val = e.currentTarget.value;
                if (val === '__external__') {
                  updateActiveSlide({ mobileHref: isExternalHref(mobileHrefVal) ? mobileHrefVal : 'https://' });
                } else {
                  updateActiveSlide({ mobileHref: val || undefined });
                }
              }}
            >
              <option value="">Igual que el botón principal ({activeSlide.primaryCta.href || '/catalogo'})</option>
              {#each internalGroups as group (group)}
                {@const groupItems = internalDestinations.filter((d) => d.group === group)}
                {#if groupItems.length}
                  <optgroup label={group}>
                    {#each groupItems as item (item.value)}
                      <option value={item.value}>{item.label}</option>
                    {/each}
                  </optgroup>
                {/if}
              {/each}
              <option value="__external__">Enlace externo personalizado (https://)</option>
            </select>

            {#if mobileIsExternal}
              <input
                type="url"
                style="margin-top:6px"
                placeholder="https://ejemplo.com/promo"
                value={mobileHrefVal}
                oninput={(e) => {
                  mobileCustomErr = '';
                  updateActiveSlide({ mobileHref: e.currentTarget.value });
                }}
                onblur={(e) => {
                  const res = normalizeExternalHref(e.currentTarget.value);
                  if (!res.ok) mobileCustomErr = res.error;
                  else {
                    mobileCustomErr = '';
                    updateActiveSlide({ mobileHref: res.href });
                  }
                }}
              />
              {#if mobileCustomErr}<span class="err">{mobileCustomErr}</span>{/if}
            {/if}
          </div>
        </div>
      </div>

    {:else if section === 'banner'}
      <div class="field"><label for="bn-t">Texto</label><input id="bn-t" type="text" bind:value={draft.banner.text} placeholder="Envío gratis desde $50" /></div>
      <div class="field"><label for="bn-s">Subtexto <span class="muted">(opcional)</span></label><input id="bn-s" type="text" bind:value={draft.banner.subtitle} /></div>
      <div class="field"><span class="label">Imagen <span class="muted">(opcional)</span></span>
        <ImageUploader kind="brand" max={1} altBase="" bind:images={() => (draft.banner.image ? [draft.banner.image] : []), (v) => (draft.banner.image = v[v.length - 1])} /></div>
      <div class="cols2">
        <div class="field"><label for="bn-cl">Botón <span class="muted">(opcional)</span></label>
          <input id="bn-cl" type="text" value={draft.banner.cta?.label ?? ''} oninput={(e) => (draft.banner.cta = { label: e.currentTarget.value, href: draft.banner.cta?.href ?? '#catalogo' })} /></div>
        <div class="field"><label for="bn-ch">Enlace</label>
          <input id="bn-ch" type="text" value={draft.banner.cta?.href ?? ''} oninput={(e) => (draft.banner.cta = { label: draft.banner.cta?.label ?? '', href: e.currentTarget.value })} /></div>
      </div>

    {:else if section === 'categories'}
      <p class="small muted" style="margin:0 0 8px">Se arma sola con tus categorías principales. Aquí puedes darle a cada una una <b>foto propia</b> (para tu marca) o elegir un <b>icono</b> de la biblioteca. Si no eliges nada, usa el icono por defecto.</p>
      {#each parents as c (c.id)}
        {@const v = visual(c.id)}
        <div class="card" style="margin-bottom:8px">
          <p style="margin:0 0 8px"><b>{c.name}</b></p>
          <div class="field"><span class="label">Foto <span class="muted">(opcional, tiene prioridad)</span></span>
            <ImageUploader kind="brand" max={1} altBase={c.name} bind:images={() => (v.image ? [v.image] : []), (list) => setVisual(c.id, { image: list[list.length - 1] })} /></div>
          {#if !v.image}
            <div class="field"><span class="label">Icono</span>
              <IconPicker idBase={`cat-${c.id}`} label={`Icono de ${c.name}`} value={v.icon ?? ''} allowNone builtin={ICONS} library={$iconLibrary} onpick={(val) => setVisual(c.id, { icon: val })} /></div>
          {/if}
        </div>
      {:else}
        <p class="small muted">Todavía no tienes categorías. Créalas en <b>Productos</b>.</p>
      {/each}

    {:else if section === 'collections'}
      {@const newsCutoff = normalizeMerchandising(draft.merchandising).newDays}
      <p class="small muted" style="margin:0 0 8px">Novedades y Ofertas se llenan solas. Si no quieres mostrarlas, apágalas: desaparecen del inicio, de la página de colecciones y del mapa del sitio.</p>
      <label class="switch"><input type="checkbox" bind:checked={draft.home.news} disabled={false} />Novedades <span class="small muted">(lo que agregaste en los últimos {newsCutoff} {newsCutoff === 1 ? 'día' : 'días'})</span></label>
      <label class="switch"><input type="checkbox" bind:checked={draft.home.offers} disabled={false} />Ofertas <span class="small muted">(productos con precio rebajado)</span></label>

      <fieldset disabled={!premium} style="border:0;padding:0;margin:12px 0 0;min-width:0">
        <h3 style="margin:0 0 6px">Otras colecciones {#if !premium}<span class="chip accent">★ Premium</span>{/if}</h3>
        <p class="small muted" style="margin:0 0 8px">Elige hasta {MAX_HOME}. Úsalo por temporada: Día de la Madre, Navidad, regreso a clases…</p>
        {#each $collections as c (c.id)}
          <label class="switch">
            <input type="checkbox" checked={chosen.includes(c.id)} disabled={!chosen.includes(c.id) && chosen.length >= MAX_HOME} onchange={() => toggleCollection(c.id)} />
            {c.title}
          </label>
        {:else}
          <p class="small muted">Todavía no tienes colecciones.</p>
        {/each}
        {#if chosen.length > 1}
          <ol class="list" aria-label="Orden de las colecciones elegidas" style="margin-top:8px">
            {#each chosen as id, i (id)}
              <li>
                <span>{$collections.find((c) => c.id === id)?.title ?? id}</span>
                <span class="row" style="gap:4px">
                  <button type="button" class="btn ghost sm icon" aria-label="Subir" disabled={i === 0} onclick={() => moveCollection(id, -1)}>↑</button>
                  <button type="button" class="btn ghost sm icon" aria-label="Bajar" disabled={i === chosen.length - 1} onclick={() => moveCollection(id, 1)}>↓</button>
                </span>
              </li>
            {/each}
          </ol>
        {/if}
      </fieldset>

    {:else if section === 'catalog'}
      <div class="field"><label for="c-kick">Texto pequeño sobre el título <span class="muted">(opcional)</span></label><input id="c-kick" type="text" bind:value={draft.catalog.kicker} /></div>
      <div class="field"><label for="c-title">Título del catálogo</label><input id="c-title" type="text" bind:value={draft.catalog.title} /></div>
      <div class="field"><label for="c-ph">Texto del buscador</label><input id="c-ph" type="text" bind:value={draft.catalog.searchPlaceholder} /></div>

    {:else if section === 'highlights'}
      <p class="small muted" style="margin:0 0 8px">Frases cortas que dan confianza: envíos, garantía, atención… (hasta {MAX_ITEMS}).</p>
      {#each draft.highlights as h, i (i)}
        <div class="card" style="margin-bottom:8px">
          <div class="cols2">
            <div class="field"><label for={`hl-i-${i}`}>Icono</label>
              <IconPicker idBase={`hl-i-${i}`} label="Icono de la ventaja" value={h.icon} builtin={ICONS} library={$iconLibrary} onpick={(val) => (h.icon = val || 'check')} /></div>
            <div class="field"><label for={`hl-t-${i}`}>Título</label><input id={`hl-t-${i}`} type="text" bind:value={h.title} /></div>
          </div>
          <div class="field"><label for={`hl-x-${i}`}>Texto</label><input id={`hl-x-${i}`} type="text" bind:value={h.text} /></div>
          <button type="button" class="btn ghost sm" onclick={() => (draft.highlights = draft.highlights.filter((_, k) => k !== i))}><Icon name="trash" size={16} />Quitar</button>
        </div>
      {/each}
      <button type="button" class="btn ghost sm" disabled={draft.highlights.length >= MAX_ITEMS} onclick={() => (draft.highlights = [...draft.highlights, { icon: 'check', title: '', text: '' }])}><Icon name="plus" size={16} />Añadir ventaja</button>

    {:else if section === 'testimonials'}
      <p class="small muted" style="margin:0 0 8px">Lo que dicen tus clientes (hasta {MAX_ITEMS}). Usa solo opiniones reales.</p>
      {#each draft.testimonials as t, i (i)}
        <div class="card" style="margin-bottom:8px">
          <div class="field"><label for={`ts-q-${i}`}>Opinión</label><textarea id={`ts-q-${i}`} bind:value={t.quote} style="min-height:64px"></textarea></div>
          <div class="cols2">
            <div class="field"><label for={`ts-a-${i}`}>Nombre</label><input id={`ts-a-${i}`} type="text" bind:value={t.author} /></div>
            <div class="field"><label for={`ts-r-${i}`}>Detalle <span class="muted">(opcional)</span></label><input id={`ts-r-${i}`} type="text" bind:value={t.role} placeholder="Cliente desde 2024" /></div>
          </div>
          <button type="button" class="btn ghost sm" onclick={() => (draft.testimonials = draft.testimonials.filter((_, k) => k !== i))}><Icon name="trash" size={16} />Quitar</button>
        </div>
      {/each}
      <button type="button" class="btn ghost sm" disabled={draft.testimonials.length >= MAX_ITEMS} onclick={() => (draft.testimonials = [...draft.testimonials, { quote: '', author: '', role: '' }])}><Icon name="plus" size={16} />Añadir opinión</button>

    {:else if section === 'about'}
      <div class="field"><label for="a-badge">Etiqueta <span class="muted">(opcional)</span></label><input id="a-badge" type="text" bind:value={draft.about.badge} /></div>
      <div class="field"><label for="a-title">Título</label><input id="a-title" type="text" bind:value={draft.about.title} /></div>
      <div class="field"><label for="a-text">Texto</label><textarea id="a-text" bind:value={draft.about.text} style="min-height:110px"></textarea></div>
      <div class="field"><span class="label">Foto de perfil <span class="muted">(opcional)</span></span>
        <ImageUploader kind="brand" max={1} altBase={draft.about.title} bind:images={() => (draft.about.avatar ? [draft.about.avatar] : []), (v) => (draft.about.avatar = v[v.length - 1])} /></div>
      <div class="field"><span class="label">Galería <span class="muted">(opcional, hasta 6 fotos)</span></span>
        <ImageUploader kind="brand" max={6} altBase={draft.about.title} bind:images={() => draft.about.gallery, (v) => (draft.about.gallery = v)} /></div>
      <h3 style="margin:14px 0 6px">Botones</h3>
      <p class="small muted" style="margin:0 0 8px">Personaliza los botones de acción y elige si abren una parte de la tienda o un enlace externo.</p>
      <div class="card" style="margin-bottom:8px">
        <CtaEditor
          idPrefix="a-c1"
          labelText="Texto del botón principal"
          destinationLabel="Destino del botón principal"
          cta={draft.about.cta}
          defaultInternalHref="#"
          placeholder="Escríbenos por WhatsApp"
          optional={true}
          includeWhatsApp={true}
          onchange={setAboutPrimaryCta}
        />
      </div>
      <div class="card" style="margin-bottom:8px">
        <CtaEditor
          idPrefix="a-c2"
          labelText="Texto del botón secundario"
          destinationLabel="Destino del botón secundario"
          cta={aboutSecondaryValue}
          defaultInternalHref="/nosotros"
          placeholder="Conócenos más"
          optional={true}
          includeWhatsApp={true}
          onchange={setAboutSecondaryCta}
        />
      </div>

      <h3 style="margin:14px 0 6px">Redes sociales</h3>
      <p class="small muted" style="margin:0 0 8px">Aparecen en esta sección y en tu página «Nosotros». Añade las que quieras.</p>
      {#each socials as sc, i (i)}
        <div class="card" style="margin-bottom:8px">
          <div class="field"><span class="label">Icono</span>
            <IconPicker idBase={`so-${i}`} label="Icono de la red" value={sc.network ?? 'web'} builtin={NETWORK_ICONS} library={$iconLibrary} onpick={(val) => (sc.network = val || 'web')} /></div>
          <div class="cols2">
            <div class="field"><label for={`so-l-${i}`}>Texto <span class="muted">(opcional)</span></label><input id={`so-l-${i}`} type="text" bind:value={sc.label} placeholder="Instagram" /></div>
            <div class="field"><label for={`so-h-${i}`}>Enlace, correo o teléfono</label><input id={`so-h-${i}`} type="text" bind:value={sc.href} onblur={() => fixSocial(i)} placeholder="instagram.com/mi_tienda" /></div>
          </div>
          <button type="button" class="btn ghost sm" onclick={() => removeSocial(i)}><Icon name="trash" size={16} />Quitar</button>
        </div>
      {/each}
      <button type="button" class="btn ghost sm" disabled={socials.length >= MAX_SOCIALS} onclick={addSocial}><Icon name="plus" size={16} />Añadir red social</button>
    {/if}
  </fieldset>

  <p class="small muted" style="margin-top:12px">Los cambios se ven en la vista previa al instante. Se publican en tu tienda cuando pulsas «Publicar».</p>
</div>
