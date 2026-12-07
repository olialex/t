<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { untrack } from 'svelte';
  import type { SeoMeta, StoreConfig } from '../../types.ts';
  import { normalizePhone } from '../../lib/whatsapp.ts';
  import { cleanLocal, isForeign, phoneError, toLocal, toStored } from '../../lib/phone.ts';
  import { allowed, categories, collections, config, products, repo, saveConfig } from '../state.ts';
  import { cleanSeo, getSeoGenerator, pageSuggestion } from '../../lib/seo-assistant.ts';
  import type { PageKind } from '../../lib/seo-assistant.ts';
  import { rateStatus } from '../../lib/rate.ts';
  import { storeBase } from '../../lib/urls.ts';
  import { DEFAULT_INVENTORY, normalizeInventory, type InventorySettings } from '../../lib/inventory.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import SaveBar from './SaveBar.svelte';
  import SeoFields from './SeoFields.svelte';

  const clone = <T,>(v: T): T => deepClone($state.snapshot(v)) as T;
  let draft = $state<StoreConfig>(clone($config!));
  let fulfillmentText = $state(($config!.checkout.fulfillment ?? []).join('\n'));
  let rateText = $state(String($config!.money.secondary?.rate ?? ''));
  let busy = $state(false);
  let showErrors = $state(false);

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

  function toggleSecondary(on: boolean) {
    draft.money.secondary = on ? { symbol: 'Bs', rate: rate > 0 ? rate : 1, mode: $repo?.mode === 'supabase' ? 'auto' : 'manual' } : undefined;
    if (on && !(rate > 0)) rateText = '1';
  }
</script>

<div class="two-col">
<div class="col">
  <details class="acc" open>
    <summary>Pedidos por WhatsApp</summary>
    <div class="acc-body">
    <div class="field" style="margin-top:12px">
      <span class="label" id="s-phone-l">Número de WhatsApp de la tienda</span>
      <!-- Tabla de dos columnas: el código de país va fijo y resaltado como cabecera; al lado se escribe el número. -->
      <div class="phone-table" role="group" aria-labelledby="s-phone-l">
        <span class="phone-head" aria-hidden="true">Código</span>
        <span class="phone-head" aria-hidden="true">Número</span>
        <span class="phone-code" id="s-phone-cc" aria-label="Código de Venezuela, más cincuenta y ocho">{foreignNow ? '—' : '+58'}</span>
        <input id="s-phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength={foreignNow ? 20 : 10}
          value={toLocal(draft.checkout.phone)} placeholder="414 1234567" aria-describedby="s-phone-cc s-phone-h" aria-invalid={showErrors && !!errors.phone}
          oninput={(e) => { const v = foreignNow ? e.currentTarget.value.replace(/\D/g, '') : cleanLocal(e.currentTarget.value); e.currentTarget.value = v; draft.checkout.phone = foreignNow ? v : toStored(v); if (!v) foreignNow = false; }} />
      </div>
      {#if showErrors && errors.phone}<span class="err" id="s-phone-h">{errors.phone}</span>
      {:else}<span class="hint" id="s-phone-h">{foreignNow ? 'Tu número guardado no es de Venezuela (+58); se respeta tal cual. Bórralo para escribir uno nuevo.' : 'Escribe solo los 10 dígitos, sin el 0 del inicio. Aquí llegan los pedidos de tus clientes.'}</span>{/if}
    </div>
    <div class="field">
      <label for="s-ful">Formas de entrega <span class="muted">(una por línea)</span></label>
      <textarea id="s-ful" bind:value={fulfillmentText} placeholder={'Retiro en tienda\nDelivery'}></textarea>
      <span class="hint">Si lo dejas vacío, no se pregunta al cliente.</span>
    </div>
    <div class="field">
      <label for="s-free">Envío gratis desde (USD) <span class="muted">(opcional)</span></label>
      <input id="s-free" type="number" min="0" step="1" value={draft.checkout.freeShippingFrom ?? ''} onchange={(e) => (draft.checkout.freeShippingFrom = e.currentTarget.value === '' ? undefined : Math.max(0, Number(e.currentTarget.value)))} />
    </div>
    <div class="field">
      <label for="s-note">Nota para el cliente al comprar <span class="muted">(opcional)</span></label>
      <input id="s-note" type="text" bind:value={draft.checkout.note} />
    </div>
    </div>
  </details>

  <details class="acc">
    <summary>Inventario</summary>
    <div class="acc-body">
    <p class="muted small">Valores generales para avisarte antes de que se acabe un producto. El lead time se puede ajustar por producto en la pestaña Inventario.</p>
    <div class="cols2">
      <div class="field"><label for="i-win">Días de ventas a mirar</label><input id="i-win" type="text" inputmode="numeric" value={inv.windowDays} onchange={(e) => setInv('windowDays', e)} /><span class="hint">Entre 7 y 180. Con más días, el promedio es más estable.</span></div>
      <div class="field"><label for="i-lt">Lead time general (días)</label><input id="i-lt" type="text" inputmode="numeric" value={inv.leadTime} onchange={(e) => setInv('leadTime', e)} /><span class="hint">Lo que tarda tu proveedor en entregar.</span></div>
    </div>
    <p class="small" style="margin:6px 0 4px"><b>Colchón de seguridad</b> (días extra de venta que quieres tener de reserva)</p>
    <div class="cols2">
      <div class="field"><label for="i-sa">Productos clase A</label><input id="i-sa" type="text" inputmode="numeric" value={inv.safetyA} onchange={(e) => setInv('safetyA', e)} /></div>
      <div class="field"><label for="i-sb">Clase B</label><input id="i-sb" type="text" inputmode="numeric" value={inv.safetyB} onchange={(e) => setInv('safetyB', e)} /></div>
      <div class="field"><label for="i-sc">Clase C</label><input id="i-sc" type="text" inputmode="numeric" value={inv.safetyC} onchange={(e) => setInv('safetyC', e)} /></div>
    </div>
    </div>
  </details>
</div>
<div class="col">
  <details class="acc" open>
    <summary>Precios</summary>
    <div class="acc-body">
    <p class="muted small">Tus productos van en USD. Puedes mostrar también el equivalente en bolívares.</p>
    <label class="switch"><input type="checkbox" checked={!!draft.money.secondary} onchange={(e) => toggleSecondary(e.currentTarget.checked)} />Mostrar precio en bolívares</label>
    {#if draft.money.secondary}
      {#if !official && $config!.money.secondary?.mode}
        <fieldset class="field" style="margin-top:10px;border:0;padding:0">
          <legend class="label">¿De dónde sale la tasa?</legend>
          <label class="switch"><input type="radio" name="rate-mode" checked={rateMode === 'auto'} onchange={() => (draft.money.secondary = { ...draft.money.secondary!, mode: 'auto' })} />Automática: la tasa del día de la plataforma</label>
          <label class="switch"><input type="radio" name="rate-mode" checked={rateMode === 'manual'} onchange={() => (draft.money.secondary = { ...draft.money.secondary!, mode: 'manual' })} />Manual: yo escribo la tasa</label>
        </fieldset>
      {/if}
      <div class="cols2" style="margin-top:10px">
        <div class="field"><label for="s-rate">{official ? 'Tasa oficial de hoy (Bs por 1 USD)' : rateMode === 'auto' ? 'Tasa de hoy (Bs por 1 USD)' : 'Tasa del día (Bs por 1 USD)'}</label>
          <input id="s-rate" type="text" inputmode="decimal" bind:value={rateText} disabled={rateMode === 'auto'} aria-readonly={official} aria-invalid={showErrors && !!errors.rate} />
          {#if showErrors && errors.rate}<span class="err">{errors.rate}</span>{:else}<span class="hint" class:warn={rateStale}>{rateNote}</span>{/if}
        </div>
        <div class="field"><label for="s-sym">Símbolo</label><input id="s-sym" type="text" bind:value={draft.money.secondary.symbol} /></div>
      </div>
    {/if}
    </div>
  </details>

  <details class="acc">
    <summary>Buscadores y redes (SEO)</summary>
    <div class="acc-body">
    <p class="muted small">Así se ve tu tienda en Google y al compartir un enlace por WhatsApp o redes. Lo que dejes vacío se completa solo. Cada producto tiene su propio SEO dentro de su ficha.</p>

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
</div>

<SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
