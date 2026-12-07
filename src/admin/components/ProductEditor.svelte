<script lang="ts">
  import { untrack } from 'svelte';
  import type { AdminProduct, ProductDraft } from '../types.ts';
  import { draftFromProduct, emptyDraft, parsePrice, parseStock, validateProduct } from '../../lib/products-admin.ts';
  import { allowed, categories, config, deleteProducts, saveCategory, saveProduct } from '../state.ts';
  import { cleanSeo, getSeoGenerator, imageAlts } from '../../lib/seo-assistant.ts';
  import { autoProductDescription, titleWith } from '../../lib/seo.ts';
  import { makeUrls, storeBase } from '../../lib/urls.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import Sheet from './Sheet.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import SeoFields from './SeoFields.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import PhotoAssist from './PhotoAssist.svelte';
  import OptionsEditor from './OptionsEditor.svelte';
  import SpecsEditor from './SpecsEditor.svelte';
  import RelatedPicker from './RelatedPicker.svelte';
  import { cleanOptions, cleanSpecs } from '../../lib/product-props.ts';
  import { cleanRelated } from '../../lib/combo.ts';
  import type { DraftPatch } from '../../lib/ai/product-photo.ts';

  let { product, open = $bindable(false) }: { product: AdminProduct | 'new' | null; open: boolean } = $props();

  let draft = $state<ProductDraft>(emptyDraft(''));
  let priceText = $state('');
  let oldPriceText = $state('');
  let stockText = $state('');
  let tracked = $state(true);
  let showErrors = $state(false);
  let busy = $state(false);
  let confirmOpen = $state(false);
  let newCatOpen = $state(false);
  let newCatName = $state('');
  let newCatBusy = $state(false);
  let optionsOpen = $state(false);
  let specsOpen = $state(false);
  let relatedOpen = $state(false);
  // «Sin guardar»: se compara el formulario con cómo estaba al abrirlo.
  let baseline = $state('');
  const formState = () => stableJson({ d: $state.snapshot(draft), priceText, oldPriceText, stockText, tracked });
  const dirty = $derived(open && baseline !== '' && formState() !== baseline);

  // Cada vez que se abre, se carga el producto (o uno vacío).
  // untrack: solo reaccionamos a "open"; si llega un cambio en vivo mientras editas, NO se pierde tu borrador.
  $effect(() => {
    if (!open) return;
    untrack(() => {
      const base = product && product !== 'new' ? draftFromProduct($state.snapshot(product) as AdminProduct) : emptyDraft($categories[0]?.id ?? '');
      draft = structuredClone($state.snapshot(base)) as ProductDraft;
      draft.related ??= [];
      priceText = base.price ? String(base.price) : '';
      oldPriceText = base.compareAtPrice ? String(base.compareAtPrice) : '';
      tracked = base.stock !== null;
      stockText = base.stock === null ? '' : String(base.stock);
      showErrors = false;
      baseline = formState();
    });
  });

  const parsed = $derived.by(() => {
    const price = parsePrice(priceText);
    const old = oldPriceText.trim() === '' ? undefined : parsePrice(oldPriceText);
    const stock = tracked ? parseStock(stockText === '' ? '0' : stockText) : null;
    const next: ProductDraft = {
      ...draft,
      price: price ?? NaN,
      options: cleanOptions($state.snapshot(draft.options)),
      specs: cleanSpecs($state.snapshot(draft.specs)),
      related: cleanRelated($state.snapshot(draft.related), product && product !== 'new' ? product.id : ''),
      compareAtPrice: old === null ? (NaN as number) : old,
      stock: stock === undefined ? (NaN as number) : stock,
    };
    return { next, ...validateProduct(next) };
  });

  // «+ Nueva categoría» sin salir del producto: se crea al momento y queda elegida.
  async function createCategory() {
    if (newCatBusy) return;
    newCatBusy = true;
    const saved = await saveCategory({ name: newCatName, parentId: null });
    newCatBusy = false;
    if (saved) { draft.categoryId = saved.id; newCatName = ''; newCatOpen = false; }
  }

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

  // La IA solo rellena campos vacíos (ver PhotoAssist/mergeIntoDraft); aquí se aplican al formulario.
  function applyAi(p: DraftPatch) {
    const { price, seo, ...rest } = p;
    Object.assign(draft, rest);
    // Si la IA llenó opciones o propiedades, se abren para que la persona las revise.
    if (rest.options) optionsOpen = true;
    if (rest.specs) specsOpen = true;
    if (seo) draft.seo = cleanSeo(seo);
    if (price !== undefined) priceText = String(price);
  }

</script>

<Sheet bind:open {dirty} onsave={save} title={product === 'new' ? 'Nuevo producto' : 'Editar producto'}>
  {#snippet children()}
    <form id="pform" onsubmit={(e) => { e.preventDefault(); void save(); }} novalidate>
      {#if $allowed('photo_ai')}
        <PhotoAssist bind:images={draft.images} current={{ name: draft.name, subtitle: draft.subtitle, description: draft.description, categoryId: draft.categoryId, price: parsePrice(priceText) ?? NaN, options: draft.options, specs: draft.specs, seo: draft.seo }} onapply={applyAi} />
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

      <div class="cols2">
        <div class="field">
          <label for="p-cat">Categoría</label>
          <select id="p-cat" bind:value={draft.categoryId} aria-invalid={!!err('categoryId')}>
            <option value="" disabled>Elige…</option>
            {#each $categories as c}<option value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>{/each}
          </select>
          {#if err('categoryId')}<span class="err">{err('categoryId')}</span>{/if}
          {#if $allowed('catalog_edit')}
            {#if newCatOpen}
              <div class="row" style="gap:6px">
                <label class="sr-only" for="p-newcat">Nombre de la nueva categoría</label>
                <input id="p-newcat" type="text" style="flex:1;min-width:120px" bind:value={newCatName} maxlength="60" placeholder="Nombre" autocomplete="off"
                  onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void createCategory(); } }} />
                <button type="button" class="btn sm" disabled={newCatBusy || newCatName.trim().length < 2} onclick={createCategory}>Crear</button>
                <button type="button" class="btn ghost sm" onclick={() => { newCatOpen = false; newCatName = ''; }}>Cancelar</button>
              </div>
            {:else}
              <button type="button" class="btn ghost sm" style="width:fit-content" onclick={() => (newCatOpen = true)}>+ Nueva categoría</button>
            {/if}
          {/if}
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

      <details class="acc">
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
          <div class="cols2">
            <div class="field"><label for="p-sku">Código (SKU)</label><input id="p-sku" type="text" bind:value={draft.sku} /></div>
            <div class="field"><label for="p-badge">Etiqueta</label><input id="p-badge" type="text" bind:value={draft.badge} placeholder="Nuevo, Oferta…" /></div>
          </div>
        </div>
      </details>

      <details class="acc">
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
        <summary>Tallas, colores y otras opciones <span class="muted small">{draft.options.length ? `(${draft.options.length})` : '(opcional)'}</span></summary>
        <div class="acc-body"><OptionsEditor bind:options={draft.options} /></div>
      </details>

      <details class="acc" bind:open={specsOpen}>
        <summary>Propiedades del producto <span class="muted small">{draft.specs.length ? `(${draft.specs.length})` : '(opcional)'}</span></summary>
        <div class="acc-body"><SpecsEditor bind:specs={draft.specs} /></div>
      </details>

      <details class="acc" bind:open={relatedOpen}>
        <summary>Se vende bien con… <span class="muted small">{draft.related?.length ? `(${draft.related.length})` : '(opcional)'}</span></summary>
        <div class="acc-body"><RelatedPicker bind:related={draft.related} selfId={product && product !== 'new' ? product.id : ''} /></div>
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
