<script lang="ts">
  import { untrack } from 'svelte';
  import type { AdminProduct, ProductDraft } from '../types.ts';
  import {
    draftFromProduct, emptyDraft, normalizeOfferEndInput, parsePrice, parseStock,
    toOfferDateInputValue, validateProduct,
  } from '../../lib/products-admin.ts';
  import { allowed, categories, config, deleteProducts, saveProduct } from '../state.ts';
  import { cleanSeo, getSeoGenerator, imageAlts } from '../../lib/seo-assistant.ts';
  import { autoProductDescription, titleWith } from '../../lib/seo.ts';
  import { makeUrls, storeBase } from '../../lib/urls.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import Sheet from './Sheet.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import SeoFields from './SeoFields.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import PhotoAssist from './PhotoAssist.svelte';
  import type { DraftPatch } from '../../lib/ai/product-photo.ts';

  let { product, open = $bindable(false) }: { product: AdminProduct | 'new' | null; open: boolean } = $props();

  let draft = $state<ProductDraft>(emptyDraft(''));
  let priceText = $state('');
  let oldPriceText = $state('');
  let offerDateText = $state('');
  let stockText = $state('');
  let tracked = $state(true);
  let showErrors = $state(false);
  let busy = $state(false);
  let confirmOpen = $state(false);
  let detailsOpen = $state(false);
  let seoOpen = $state(false);
  let optionsOpen = $state(false);
  let specsOpen = $state(false);
  // «Sin guardar»: se compara el formulario con cómo estaba al abrirlo.
  let baseline = $state('');
  const formState = () => stableJson({ d: $state.snapshot(draft), priceText, oldPriceText, offerDateText, stockText, tracked });
  const dirty = $derived(open && baseline !== '' && formState() !== baseline);

  // Cada vez que se abre, se carga el producto (o uno vacío).
  // untrack: solo reaccionamos a "open"; si llega un cambio en vivo mientras editas, NO se pierde tu borrador.
  $effect(() => {
    if (!open) return;
    untrack(() => {
      const base = product && product !== 'new' ? draftFromProduct($state.snapshot(product) as AdminProduct) : emptyDraft($categories[0]?.id ?? '');
      draft = structuredClone($state.snapshot(base)) as ProductDraft;
      priceText = base.price ? String(base.price) : '';
      oldPriceText = base.compareAtPrice ? String(base.compareAtPrice) : '';
      offerDateText = base.compareAtPrice && base.compareAtPrice > base.price ? toOfferDateInputValue(base.offerEndsAt) : '';
      tracked = base.stock !== null;
      stockText = base.stock === null ? '' : String(base.stock);
      showErrors = false;
      detailsOpen = false;
      seoOpen = false;
      optionsOpen = false;
      specsOpen = false;
      baseline = formState();
    });
  });

  const parsed = $derived.by(() => {
    const price = parsePrice(priceText);
    const old = oldPriceText.trim() === '' ? undefined : parsePrice(oldPriceText);
    const stock = tracked ? parseStock(stockText === '' ? '0' : stockText) : null;
    const hasOffer = typeof old === 'number' && price !== null && old > price;
    const next: ProductDraft = {
      ...draft,
      badge: undefined,
      price: price ?? NaN,
      compareAtPrice: old === null ? (NaN as number) : old,
      offerEndsAt: hasOffer ? normalizeOfferEndInput(offerDateText) : undefined,
      stock: stock === undefined ? (NaN as number) : stock,
      specs: draft.specs.map((sp) => ({ label: sp.label.trim(), value: sp.value.trim() })).filter((sp) => sp.label && sp.value),
    };
    return { next, ...validateProduct(next) };
  });

  const offerActive = $derived(
    Number.isFinite(parsed.next.price) &&
    typeof parsed.next.compareAtPrice === 'number' &&
    parsed.next.compareAtPrice > parsed.next.price,
  );
  const offerPct = $derived(
    offerActive && parsed.next.compareAtPrice
      ? Math.round((1 - parsed.next.price / parsed.next.compareAtPrice) * 100)
      : 0,
  );
  const todayIso = toOfferDateInputValue(new Date().toISOString());

  async function save() {
    showErrors = true;
    if (!parsed.valid) return;
    busy = true;
    const saved = await saveProduct(parsed.next);
    busy = false;
    if (saved) open = false;
  }
  function askRemove() {
    if (product && product !== 'new') confirmOpen = true;
  }
  async function doRemove() {
    if (!product || product === 'new') return;
    await deleteProducts([product.id]);
    open = false;
  }
  const err = (k: keyof typeof parsed.errors) => (showErrors ? parsed.errors[k] : undefined);

  // ---- SEO del producto ----
  const productUrls = $derived(makeUrls(storeBase($config?.slug ?? '')));
  const seoHost = $derived((typeof location !== 'undefined' ? location.host : 'tutienda.com') + productUrls.product(draft.slug || 'producto'));
  // Lo que verá la gente si el comerciante deja el SEO vacío (igual que en la tienda).
  const autoTitle = $derived(titleWith(draft.name || 'Producto', $config?.name ?? ''));
  const autoDescription = $derived(
    $config ? autoProductDescription({ name: draft.name || 'Producto', subtitle: draft.subtitle, description: draft.description, price: parsePrice(priceText) ?? 0 }, $config) : '',
  );
  async function suggestSeo() {
    const result = await getSeoGenerator().product({
      product: {
        name: draft.name || 'Producto', subtitle: draft.subtitle, description: draft.description,
        price: parsePrice(priceText) ?? 0, compareAtPrice: parsePrice(oldPriceText) ?? undefined,
        options: draft.options, inStock: !tracked || (parseStock(stockText) ?? 0) > 0,
      },
      categoryName: $categories.find((c) => c.id === draft.categoryId)?.name,
      config: $config!,
    });
    // Las fotos también reciben un texto alternativo más descriptivo (ayuda a buscadores y a lectores de pantalla).
    const alts = imageAlts(result.alt, draft.images.length);
    draft.images = draft.images.map((img, i) => ({ ...img, alt: alts[i]! }));
    return result;
  }

  const aiCurrent = $derived({
    name: draft.name,
    subtitle: draft.subtitle,
    description: draft.description,
    categoryId: draft.categoryId,
    categoryName: $categories.find((c) => c.id === draft.categoryId)?.name,
    price: parsePrice(priceText) ?? NaN,
    compareAtPrice: parsePrice(oldPriceText) ?? undefined,
    options: draft.options,
    specs: draft.specs,
    seo: draft.seo,
  });

  function applyAi(p: DraftPatch, overwriteApplied = false) {
    const { price, seo, imageAlt, ...rest } = p;
    Object.assign(draft, rest);
    if (seo) draft.seo = cleanSeo(seo);
    if (price !== undefined) priceText = String(price);
    if (imageAlt && draft.images.length) {
      const alts = imageAlts(imageAlt, draft.images.length);
      draft.images = draft.images.map((img, i) => (overwriteApplied || !img.alt?.trim() ? { ...img, alt: alts[i]! } : img));
    }
    if (rest.subtitle !== undefined || rest.description !== undefined) detailsOpen = true;
    if (seo) seoOpen = true;
    if (rest.options) optionsOpen = true;
    if (rest.specs) specsOpen = true;
  }

  function addOption() { draft.options = [...draft.options, { name: '', values: [] }]; }
  function addSpec() { draft.specs = [...draft.specs, { label: '', value: '' }]; }
</script>

<Sheet bind:open {dirty} onsave={save} title={product === 'new' ? 'Nuevo producto' : 'Editar producto'}>
  {#snippet children()}
    <form id="pform" onsubmit={(e) => { e.preventDefault(); void save(); }} novalidate>
      {#if $allowed('photo_ai')}
        <PhotoAssist bind:images={draft.images} current={aiCurrent} onapply={applyAi} />
      {/if}
      <div class="field">
        <label for="p-name">Nombre</label>
        <input id="p-name" type="text" bind:value={draft.name} aria-invalid={!!err('name')} aria-describedby={err('name') ? 'e-name' : undefined} />
        {#if err('name')}<span id="e-name" class="err">{err('name')}</span>{/if}
      </div>

      <div class="cols2">
        <div class="field">
          <label for="p-price">Precio (USD)</label>
          <input id="p-price" type="text" inputmode="decimal" bind:value={priceText} placeholder="0,00" aria-invalid={!!err('price')} />
          {#if err('price')}<span class="err">{err('price')}</span>{/if}
        </div>
        <div class="field">
          <label for="p-old">Precio anterior <span class="muted">(opcional)</span></label>
          <input id="p-old" type="text" inputmode="decimal" bind:value={oldPriceText} placeholder="Para mostrar oferta" aria-invalid={!!err('compareAtPrice')} />
          {#if err('compareAtPrice')}<span class="err">{err('compareAtPrice')}</span>{/if}
        </div>
      </div>

      {#if offerActive}
        <div class="offer-box">
          <div class="row between" style="gap:8px">
            <span class="chip contrast">{offerPct >= 1 ? `Oferta activa · -${offerPct}%` : 'Oferta activa'}</span>
            <button type="button" class="btn ghost sm" onclick={() => { oldPriceText = ''; offerDateText = ''; }}>Quitar oferta</button>
          </div>
          <div class="field" style="margin:8px 0 0">
            <label for="p-offer-end">Fecha límite de oferta <span class="muted">(opcional)</span></label>
            <div class="row" style="gap:8px;flex-wrap:nowrap">
              <input id="p-offer-end" type="date" min={todayIso} bind:value={offerDateText} style="flex:1" />
              {#if offerDateText}
                <button type="button" class="btn ghost sm" onclick={() => (offerDateText = '')}>Sin límite</button>
              {/if}
            </div>
            <span class="hint">Si pones fecha, al vencer vuelve automáticamente al precio anterior.</span>
          </div>
        </div>
      {/if}

      <div class="cols2">
        <div class="field">
          <label for="p-cat">Categoría</label>
          <select id="p-cat" bind:value={draft.categoryId} aria-invalid={!!err('categoryId')}>
            <option value="" disabled>Elige…</option>
            {#each $categories as c}<option value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>{/each}
          </select>
          {#if err('categoryId')}<span class="err">{err('categoryId')}</span>{/if}
        </div>
        <div class="field">
          <span class="label" id="l-stock">Stock</span>
          <label class="switch"><input type="checkbox" bind:checked={tracked} />Controlar stock</label>
          {#if tracked}
            <input type="text" inputmode="numeric" aria-labelledby="l-stock" bind:value={stockText} placeholder="0" aria-invalid={!!err('stock')} />
            {#if err('stock')}<span class="err">{err('stock')}</span>{/if}
          {:else}<span class="hint">Siempre disponible.</span>{/if}
        </div>
      </div>

      <label class="switch"><input type="checkbox" bind:checked={draft.active} />Visible en la tienda</label>

      <div class="field" style="margin-top:14px">
        <span class="label">Fotos</span>
        <ImageUploader bind:images={draft.images} altBase={draft.name} />
      </div>

      <details class="acc" bind:open={detailsOpen}>
        <summary>Más detalles <span class="muted small">(opcional)</span></summary>
        <div class="acc-body">
          <div class="field"><label for="p-sub">Subtítulo</label><input id="p-sub" type="text" bind:value={draft.subtitle} /></div>
          <div class="field"><label for="p-desc">Descripción</label><textarea id="p-desc" bind:value={draft.description}></textarea></div>
          {#if product && product !== 'new'}
            <div class="field">
              <label for="p-slug">Enlace del producto</label>
              <input id="p-slug" type="text" bind:value={draft.slug} />
              <span class="hint">Solo letras, números y guiones. Si lo cambias, el enlace anterior sigue funcionando (se redirige solo).</span>
            </div>
          {/if}
          <div class="field"><label for="p-sku">Código (SKU)</label><input id="p-sku" type="text" bind:value={draft.sku} /></div>
        </div>
      </details>

      <details class="acc" bind:open={seoOpen}>
        <summary>Buscadores y redes (SEO) <span class="muted small">(opcional)</span></summary>
        <div class="acc-body">
          <p class="small muted" style="margin-top:0">Cómo aparece este producto en Google y al compartirlo. Si no escribes nada, se usa un texto automático.</p>
          <SeoFields idBase="seo-product" fileBase={draft.name || 'producto'} host={seoHost} siteName={$config?.name ?? ''}
            value={draft.seo ?? {}} onchange={(v) => (draft.seo = cleanSeo(v))}
            fallbackTitle={autoTitle} fallbackDescription={autoDescription} fallbackImage={draft.images[0]}
            canSuggest={$allowed('assistant')} suggest={suggestSeo} />
        </div>
      </details>

      <details class="acc" bind:open={optionsOpen}>
        <summary>Tallas, colores y otras opciones <span class="muted small">(opcional)</span></summary>
        <div class="acc-body">
          {#each draft.options as opt, i}
            <div class="field">
              <label for={`o-${i}`}>Opción {i + 1}</label>
              <div class="row">
                <input id={`o-${i}`} type="text" style="flex:1" bind:value={opt.name} placeholder="Ej: Talla" />
                <button type="button" class="btn danger sm" onclick={() => (draft.options = draft.options.filter((_, k) => k !== i))}>Quitar</button>
              </div>
              <input type="text" aria-label={`Valores de ${opt.name || 'la opción'}, separados por coma`} value={opt.values.map((v) => v.label).join(', ')}
                onchange={(e) => {
                  const byLabel = new Map(opt.values.map((v) => [v.label.trim().toLowerCase(), v.hex]));
                  opt.values = e.currentTarget.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((label) => {
                      const hex = byLabel.get(label.toLowerCase());
                      return hex ? { label, hex } : { label };
                    });
                }}
                placeholder="S, M, L" />
              <span class="hint">Separa los valores con coma. Si el producto no tiene opciones, no hace falta nada aquí.</span>
            </div>
          {/each}
          <button type="button" class="btn ghost sm" onclick={addOption}>+ Añadir opción</button>
        </div>
      </details>

      <details class="acc" bind:open={specsOpen}>
        <summary>Especificaciones <span class="muted small">(opcional)</span></summary>
        <div class="acc-body">
          {#each draft.specs as spec, i}
            <div class="row" style="margin-bottom:8px;align-items:center">
              <input type="text" style="flex:1;min-width:110px" bind:value={spec.label} placeholder="Ej: Material" aria-label={`Dato ${i + 1}`} />
              <input type="text" style="flex:1.2;min-width:120px" bind:value={spec.value} placeholder="Ej: 100% algodón" aria-label={`Valor ${i + 1}`} />
              <button type="button" class="btn danger sm" onclick={() => (draft.specs = draft.specs.filter((_, k) => k !== i))}>Quitar</button>
            </div>
          {/each}
          <button type="button" class="btn ghost sm" onclick={addSpec}>+ Añadir especificación</button>
        </div>
      </details>
    </form>
  {/snippet}
  {#snippet footer(close)}
    {#if product && product !== 'new'}<button class="btn danger" type="button" onclick={askRemove} style="margin-right:auto">Eliminar</button>{/if}
    <button class="btn ghost" type="button" onclick={close}>Cancelar</button>
    <button class="btn" type="submit" form="pform" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
  {/snippet}
</Sheet>

{#if product && product !== 'new'}
  <ConfirmDialog
    bind:open={confirmOpen}
    title="Eliminar producto"
    message={`¿Eliminar "${product.name}"? Esta acción no se puede deshacer.`}
    confirmLabel="Eliminar"
    onconfirm={doRemove}
  />
{/if}
