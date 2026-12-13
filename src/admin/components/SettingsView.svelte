<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { untrack } from 'svelte';
  import type { SeoMeta, StoreConfig } from '../../types.ts';
  import { normalizePhone } from '../../lib/whatsapp.ts';
  import { cleanLocal, isForeign, phoneError, toLocal, toStored } from '../../lib/phone.ts';
  import { allowed, categories, collections, config, products, repo, saveConfig, tenant } from '../state.ts';
  import { cleanSeo, getSeoGenerator, pageSuggestion } from '../../lib/seo-assistant.ts';
  import type { PageKind } from '../../lib/seo-assistant.ts';
  import { rateStatus } from '../../lib/rate.ts';
  import { storeBase } from '../../lib/urls.ts';
  import { DEFAULT_INVENTORY, normalizeInventory, type InventorySettings } from '../../lib/inventory.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import SaveBar from './SaveBar.svelte';
  import SeoFields from './SeoFields.svelte';
  import MerchandisingPanel from './MerchandisingPanel.svelte';
  import { PANEL_ADVANCED, visibleSettingsSections } from '../../lib/simple-mode.ts';
  import Tip from './Tip.svelte';
  import PlanCard from './PlanCard.svelte';
  import { packageOf } from '../../lib/service.ts';

  let { focusTarget = '' }: { focusTarget?: string } = $props();

  const clone = <T,>(v: T): T => deepClone($state.snapshot(v)) as T;
  let draft = $state<StoreConfig>(clone($config!));
  let fulfillmentText = $state(($config!.checkout.fulfillment ?? []).join('\n'));
  let rateText = $state(String($config!.money.secondary?.rate ?? ''));
  let busy = $state(false);
  let showErrors = $state(false);

  $effect(() => {
    if (focusTarget === 'merchandising') {
      requestAnimationFrame(() => {
        document.getElementById('merchandising')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  });

  const fromText = $derived(
    { ...clone(draft), checkout: { ...clone(draft.checkout), fulfillment: fulfillmentText.split('\n').map((s) => s.trim()).filter(Boolean) } } as StoreConfig,
  );
  const rate = $derived(Number(rateText.replace(',', '.')));
  // Con Supabase la tasa es la oficial (BCV) y la actualiza un proceso programado: el comercio solo la ve.
  const official = $derived($repo?.mode === 'supabase');
  const rateMode = $derived(official ? 'auto' : (draft.money.secondary?.mode ?? 'manual'));
  const candidate = $derived.by<StoreConfig>(() => {
    const c = clone(fromText);
    if (c.money.secondary) {
      const before = $config!.money.secondary;
      if (rateMode === 'auto') {
        // Tasa automática: la pone la plataforma, aquí solo se muestra.
        c.money.secondary = { ...c.money.secondary, rate: before?.rate ?? 1, updatedAt: before?.updatedAt, mode: 'auto' };
      } else {
        // La fecha solo cambia cuando cambia la tasa: así el panel sabe cuándo avisar que está vieja.
        const changed = Number.isFinite(rate) && rate !== before?.rate;
        c.money.secondary = { ...c.money.secondary, rate: Number.isFinite(rate) ? rate : 0, updatedAt: changed ? new Date().toISOString() : before?.updatedAt, mode: 'manual' };
      }
    }
    return c;
  });
  const dirty = $derived(stableJson(candidate) !== stableJson($config));
  const errors = $derived({
    phone: phoneError(draft.checkout.phone),
    rate: draft.money.secondary && rateMode === 'manual' && !(rate > 0) ? 'La tasa debe ser mayor que 0.' : '',
  });
  const valid = $derived(!errors.phone && !errors.rate);
  // Número de otro país ya guardado: se deja tal cual hasta que la persona lo borre.
  let foreignNow = $state(isForeign($config?.checkout.phone));
  const inv = $derived(normalizeInventory(draft.inventory));
  function setInv(key: keyof InventorySettings, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    draft.inventory = { ...inv, [key]: input.value.trim() === '' ? DEFAULT_INVENTORY[key] : Number(input.value) };
    input.value = String(normalizeInventory(draft.inventory)[key]);
  }

  function reset() {
    const c = $config!;
    draft = clone(c);
    fulfillmentText = (c.checkout.fulfillment ?? []).join('\n');
    rateText = String(c.money.secondary?.rate ?? '');
  }
  // Si otra persona cambia los ajustes y tú no has editado nada, se actualiza sola.
  // Tras publicar, el servidor puede devolver la configuración «normalizada» (valores por defecto, orden…). Si la persona
  // no volvió a editar, se adopta esa versión; así «Publicar» no reaparece.
  let published: string | null = null;
  $effect(() => {
    void $config;
    untrack(() => {
      if (!dirty || (published !== null && stableJson(candidate) === published)) { reset(); published = null; }
    });
  });

  async function save() {
    showErrors = true;
    if (!valid) return;
    busy = true;
    const c = clone(candidate);
    c.checkout.phone = normalizePhone(c.checkout.phone);
    // El título y la descripción del inicio nunca quedan vacíos.
    c.seo.title = c.seo.title.trim() || c.name;
    c.seo.description = c.seo.description.trim() || (await getSeoGenerator().page(pageInput('home'))).description;
    const saved = await saveConfig(c);
    busy = false;
    if (saved) { reset(); published = stableJson(candidate); }
  }
  // ---- Aviso de la tasa ----
  const rateNote = $derived.by(() => {
    const st = rateStatus($config!.money);
    if (official) {
      if (st.state === 'stale') return `La tasa oficial lleva ${st.days} días sin actualizarse. Se actualiza sola cada día hábil; si sigue así, avisa al administrador de la plataforma.`;
      return `Tasa oficial${$config!.money.secondary?.source ? ` (${$config!.money.secondary.source})` : ''}: se actualiza sola cada día hábil. No se puede cambiar.`;
    }
    if ($config!.money.secondary?.mode === 'auto') return `Automática${$config!.money.secondary.source ? ` (${$config!.money.secondary.source})` : ''}: se actualiza sola, no tienes que cambiarla.`;
    if (st.state === 'ok') return `Actualizada ${st.days === 0 ? 'hoy' : `hace ${st.days} ${st.days === 1 ? 'día' : 'días'}`}. Se aplica a toda la tienda.`;
    if (st.state === 'stale') return `Lleva ${st.days} días sin actualizarse: cámbiala para que los precios en Bs sean correctos.`;
    return 'Actualízala cuando cambie: se aplica a toda la tienda.';
  });
  const rateStale = $derived((official || rateMode !== 'auto') && ['stale', 'unknown'].includes(rateStatus($config!.money).state));

  // ---- SEO por página ----
  const host = $derived((typeof location !== 'undefined' ? location.host : 'tutienda.com') + storeBase($config!.slug));
  const topCategories = $derived($categories.filter((c) => !c.parentId).map((c) => c.name));
  const pageInput = (kind: PageKind) => ({
    kind,
    config: { name: draft.name, tagline: draft.tagline, catalog: draft.catalog },
    productCount: $products.length,
    names: kind === 'collections' ? ['Novedades', 'Ofertas', ...$collections.map((c) => c.title)] : topCategories,
  });
  const suggestFor = (kind: PageKind) => async () => getSeoGenerator().page(pageInput(kind));
  const fallbackFor = (kind: PageKind) => {
    const { title, description } = pageSeoText(kind);
    return { title, description };
  };
  // Texto automático que verá la gente si el comerciante no escribe nada (mismo que genera la plantilla).
  const pageSeoText = (kind: PageKind) => pageSuggestion(pageInput(kind));
  type SeoPage = 'catalog' | 'collections';
  const setPageSeo = (page: SeoPage, v: SeoMeta) =>
    (draft.pagesSeo = { ...draft.pagesSeo, [page]: cleanSeo(v) });

  // Índice de secciones: abre la sección y baja hasta ella.
  const SECTIONS = [
    ['s-pedidos', 'Pedidos'], ['s-precios', 'Precios'], ['s-inventario', 'Inventario'], ['merchandising', 'Orden'], ['s-seo', 'Google'], ['s-plan', 'Mi plan'],
  ] as const;
  function jump(id: string) {
    const el = document.getElementById(id);
    if (el instanceof HTMLDetailsElement) el.open = true;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const myPackage = $derived(packageOf($tenant?.dbPlan ?? ($tenant?.plan === 'premium' ? 'pro' : 'basic')));

  function toggleSecondary(on: boolean) {
    draft.money.secondary = on ? { symbol: 'Bs', rate: rate > 0 ? rate : 1, mode: $repo?.mode === 'supabase' ? 'auto' : 'manual' } : undefined;
    if (on && !(rate > 0)) rateText = '1';
  }
</script>

<nav class="jump" aria-label="Ir a una sección">
  {#each visibleSettingsSections(SECTIONS) as [id, label] (id)}
    <button type="button" class="pill" onclick={() => jump(id)}>{label}</button>
  {/each}
</nav>

<div class="page-col">
  <details class="acc" id="s-pedidos" open>
    <summary>Pedidos por WhatsApp</summary>
    <div class="acc-body">
      <div class="field">
        <span class="label-row"><span class="label" id="s-phone-l">Tu número de WhatsApp</span><Tip text="Escribe solo los 10 dígitos, sin el 0 del inicio. Aquí llegan los pedidos de tus clientes." label="Ayuda: número de WhatsApp" /></span>
        <div class="phone-table" role="group" aria-labelledby="s-phone-l">
          <span class="phone-head" aria-hidden="true">Código</span>
          <span class="phone-head" aria-hidden="true">Número</span>
          <span class="phone-code" id="s-phone-cc" aria-label="Código de Venezuela, más cincuenta y ocho">{foreignNow ? '—' : '+58'}</span>
          <input id="s-phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength={foreignNow ? 20 : 10}
            value={toLocal(draft.checkout.phone)} placeholder="414 1234567" aria-describedby="s-phone-cc s-phone-h" aria-invalid={showErrors && !!errors.phone}
            oninput={(e) => { const v = foreignNow ? e.currentTarget.value.replace(/\D/g, '') : cleanLocal(e.currentTarget.value); e.currentTarget.value = v; draft.checkout.phone = foreignNow ? v : toStored(v); if (!v) foreignNow = false; }} />
        </div>
        {#if showErrors && errors.phone}<span class="err" id="s-phone-h">{errors.phone}</span>
        {:else if foreignNow}<span class="hint" id="s-phone-h">Número de otro país: se respeta. Bórralo para escribir uno nuevo.</span>
        {:else}<span class="sr-only" id="s-phone-h">Solo los 10 dígitos, sin el 0 inicial.</span>{/if}
      </div>
      <div class="cols2">
        <div class="field">
          <span class="label-row"><label for="s-free">Envío gratis desde (USD)</label><Tip text="Opcional. Déjalo vacío si no ofreces envío gratis." label="Ayuda: envío gratis" /></span>
          <input id="s-free" type="number" min="0" step="1" value={draft.checkout.freeShippingFrom ?? ''} onchange={(e) => (draft.checkout.freeShippingFrom = e.currentTarget.value === '' ? undefined : Math.max(0, Number(e.currentTarget.value)))} />
        </div>
        <div class="field">
          <span class="label-row"><label for="s-note">Nota para el cliente</label><Tip text="Opcional. Se muestra al comprar, por ejemplo: «Pagos por Pago Móvil o efectivo»." label="Ayuda: nota para el cliente" /></span>
          <input id="s-note" type="text" bind:value={draft.checkout.note} />
        </div>
      </div>
      <div class="field">
        <span class="label-row"><label for="s-ful">Formas de entrega</label><Tip text="Una por línea. Si lo dejas vacío, no se le pregunta al cliente." label="Ayuda: formas de entrega" /></span>
        <textarea id="s-ful" rows="3" bind:value={fulfillmentText} placeholder={'Retiro en tienda\nDelivery'}></textarea>
      </div>
    </div>
  </details>

  <details class="acc" id="s-precios" open>
    <summary>Precios</summary>
    <div class="acc-body">
      <label class="switch"><input type="checkbox" checked={!!draft.money.secondary} onchange={(e) => toggleSecondary(e.currentTarget.checked)} />Mostrar también el precio en bolívares</label>
      {#if draft.money.secondary}
        {#if !official && $config!.money.secondary?.mode}
          <fieldset class="field" style="margin-top:10px;border:0;padding:0">
            <legend class="label">¿De dónde sale la tasa?</legend>
            <label class="switch"><input type="radio" name="rate-mode" checked={rateMode === 'auto'} onchange={() => (draft.money.secondary = { ...draft.money.secondary!, mode: 'auto' })} />Automática (la del día)</label>
            <label class="switch"><input type="radio" name="rate-mode" checked={rateMode === 'manual'} onchange={() => (draft.money.secondary = { ...draft.money.secondary!, mode: 'manual' })} />Manual (yo la escribo)</label>
          </fieldset>
        {/if}
        <div class="cols2" style="margin-top:10px">
          <div class="field">
            <span class="label-row"><label for="s-rate">{official || rateMode === 'auto' ? 'Tasa de hoy' : 'Tasa del día'} (Bs por USD)</label><Tip text={rateNote} label="Ayuda: tasa" /></span>
            <input id="s-rate" type="text" inputmode="decimal" bind:value={rateText} disabled={rateMode === 'auto'} aria-readonly={official} aria-invalid={showErrors && !!errors.rate} />
            {#if showErrors && errors.rate}<span class="err">{errors.rate}</span>{:else if rateStale}<span class="hint warn">Tasa vieja: revísala.</span>{/if}
          </div>
          <div class="field"><label for="s-sym">Símbolo</label><input id="s-sym" type="text" bind:value={draft.money.secondary.symbol} /></div>
        </div>
      {/if}
    </div>
  </details>

  <details class="acc" id="s-inventario">
    <summary>Inventario</summary>
    <div class="acc-body">
      <div class="cols2">
        <div class="field"><span class="label-row"><label for="i-win">Días de ventas a mirar</label><Tip text="Entre 7 y 180. Con más días, el promedio es más estable." label="Ayuda: días de ventas" /></span><input id="i-win" type="text" inputmode="numeric" value={inv.windowDays} onchange={(e) => setInv('windowDays', e)} /></div>
        <div class="field"><span class="label-row"><label for="i-lt">Lo que tarda tu proveedor (días)</label><Tip text="Lead time general. Puedes ajustarlo por producto en la pestaña Inventario." label="Ayuda: lead time" /></span><input id="i-lt" type="text" inputmode="numeric" value={inv.leadTime} onchange={(e) => setInv('leadTime', e)} /></div>
      </div>
      <span class="label-row"><span class="label">Reserva de seguridad (días)</span><Tip text="Días extra de venta que quieres tener guardados. Los productos clase A son los que más vendes." label="Ayuda: reserva de seguridad" /></span>
      <div class="cols3">
        <div class="field"><label for="i-sa">Clase A</label><input id="i-sa" type="text" inputmode="numeric" value={inv.safetyA} onchange={(e) => setInv('safetyA', e)} /></div>
        <div class="field"><label for="i-sb">Clase B</label><input id="i-sb" type="text" inputmode="numeric" value={inv.safetyB} onchange={(e) => setInv('safetyB', e)} /></div>
        <div class="field"><label for="i-sc">Clase C</label><input id="i-sc" type="text" inputmode="numeric" value={inv.safetyC} onchange={(e) => setInv('safetyC', e)} /></div>
      </div>
    </div>
  </details>
</div>

{#if PANEL_ADVANCED.siteSeo}
<div class="page-col">
  <details class="acc" id="s-seo">
    <summary>Google y redes <span class="muted small">(SEO)</span></summary>
    <div class="acc-body">
    <p class="small muted" style="margin:0 0 12px">Cómo se ve tu tienda en Google y al compartir el enlace. <Tip text="Lo que dejes vacío se completa solo. Cada producto tiene su propio SEO dentro de su ficha." label="Ayuda: SEO" /></p>

    <details class="acc" open>
      <summary>Página de inicio</summary>
      <div class="acc-body">
        <SeoFields idBase="seo-home" fileBase={draft.name} {host} siteName={draft.name}
          value={draft.seo}
          onchange={(v) => (draft.seo = { title: v.title ?? '', description: v.description ?? '', image: v.image })}
          fallbackTitle={draft.name} fallbackDescription={fallbackFor('home').description}
          canSuggest={$allowed('assistant')} suggest={suggestFor('home')} />
      </div>
    </details>

    <details class="acc">
      <summary>Catálogo</summary>
      <div class="acc-body">
        <SeoFields idBase="seo-catalog" fileBase={`${draft.name} catalogo`} host={`${host}/catalogo`} siteName={draft.name}
          value={draft.pagesSeo?.catalog ?? {}} onchange={(v) => setPageSeo('catalog', v)}
          fallbackTitle={fallbackFor('catalog').title} fallbackDescription={fallbackFor('catalog').description}
          fallbackImage={draft.seo.image}
          canSuggest={$allowed('assistant')} suggest={suggestFor('catalog')} />
      </div>
    </details>

    <details class="acc">
      <summary>Colecciones</summary>
      <div class="acc-body">
        <SeoFields idBase="seo-collections" fileBase={`${draft.name} colecciones`} host={`${host}/colecciones`} siteName={draft.name}
          value={draft.pagesSeo?.collections ?? {}} onchange={(v) => setPageSeo('collections', v)}
          fallbackTitle={fallbackFor('collections').title} fallbackDescription={fallbackFor('collections').description}
          fallbackImage={draft.seo.image}
          canSuggest={$allowed('assistant')} suggest={suggestFor('collections')} />
      </div>
    </details>
    </div>
  </details>
</div>
{/if}

{#if PANEL_ADVANCED.merchandising}
<div class="page-col">
  <MerchandisingPanel
    value={draft.merchandising}
    products={$products}
    onchange={(next) => (draft.merchandising = next)}
  />
</div>
{/if}

<div class="page-col">
  <details class="acc" id="s-plan">
    <summary>Mi plan</summary>
    <div class="acc-body"><PlanCard pkg={myPackage} ai={$tenant?.aiPlan ?? 'off'} /></div>
  </details>
</div>

<SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
