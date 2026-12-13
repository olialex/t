import { normalizeSocials } from '../socials.ts';
import { normalizeMerchandising } from '../merchandising.ts';
import { safeCssBgUrl } from '../urls.ts';
import type { AdminProduct, Order, OrderItem, OrderStatus } from '../../admin/types.ts';
import type { Category, Collection, Img, ProductOption, StoreConfig, ThemeConfig } from '../../types.ts';
import { cleanSpecs, normalizeHex } from '../product-props.ts';
import { cleanRelated } from '../combo.ts';

/**
 * TRADUCTOR ENTRE TU BASE DE DATOS (Supabase) Y EL PANEL / LA TIENDA
 * Aquí está TODO lo que sabe cómo se llaman tus tablas y columnas. Son funciones puras (sin red), así que
 * se prueban con tests. Si algún día cambia tu esquema, este es el único archivo que se toca (junto a los 2 adaptadores).
 *
 *  products          price_usd = precio vigente · regular_price_usd + offer_percent = oferta · is_active · sort_order
 *                    attributes = { fields: [...características que elige el cliente], meta: {subtitle, sku, badge, seo, specs, previousSlugs} }
 *  product_images    path_full / path_thumb (ruta en el bucket product-images, o una URL completa) · alt · sort_order
 *  tenant_settings   whatsapp_number · rate_mode/manual_rate/show_bs · theme (jsonb) · content (jsonb) · ai_info
 */

type Row = Record<string, any>;

export const PRODUCT_BUCKET = 'product-images';
export const ASSETS_BUCKET = 'store-assets';

const isObj = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

// ---------- Imágenes (Storage) ----------

const base = (url: string) => url.replace(/\/+$/, '');

/** Ruta guardada en la base -> URL pública. Si ya es una URL completa se deja igual. */
export function storageUrl(supabaseUrl: string, bucket: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${base(supabaseUrl)}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** URL pública -> ruta guardada en la base (lo contrario de storageUrl). Una URL de otro sitio se guarda completa. */
export function storagePath(supabaseUrl: string, bucket: string, url: string): string {
  const prefix = `${base(supabaseUrl)}/storage/v1/object/public/${bucket}/`;
  return url.startsWith(prefix) ? url.slice(prefix.length).split('/').map(decodeURIComponent).join('/') : url;
}

// ---------- Características del producto (talla, color…) ----------

/** Lo que el cliente elige en la tienda: lista o botones. (Los campos de texto libre de tu base se conservan sin tocarlos.) */
const isChoice = (f: unknown): f is Row => isObj(f) && (f.kind === 'select' || f.kind === 'radio') && Array.isArray(f.options);

export function optionsFromFields(fields: unknown): ProductOption[] {
  if (!Array.isArray(fields)) return [];
  return fields.filter(isChoice).map((f) => {
    const colors = isObj(f.colors) ? f.colors : {};
    const opt: ProductOption = {
      name: str(f.name),
      values: (f.options as unknown[]).map((label) => {
        const l = str(label);
        const hex = normalizeHex(colors[l]);
        return hex ? { label: l, hex } : { label: l };
      }),
    };
    if (f.kind === 'radio') opt.kind = 'radio';
    if (f.required === true) opt.required = true;
    return opt;
  });
}

export function fieldsFromOptions(options: ProductOption[]): Row[] {
  return options
    .filter((o) => o.name.trim() && o.values.length > 0)
    .map((o) => {
      const colors: Record<string, string> = {};
      for (const v of o.values) if (v.hex) colors[v.label] = v.hex;
      const hasColors = Object.keys(colors).length > 0;
      return {
        name: o.name.trim().slice(0, 60),
        kind: o.kind === 'radio' ? 'radio' : 'select',
        options: o.values.map((v) => v.label),
        required: o.required === true,
        ...(hasColors ? { colors, swatch: true } : {}),
      };
    });
}

interface MetaIn {
  subtitle?: string;
  sku?: string;
  badge?: string;
  seo?: AdminProduct['seo'];
  previousSlugs?: string[];
  specs?: AdminProduct['specs'];
  related?: string[];
  leadTime?: number;
}

/** attributes (jsonb) a partir del producto del panel. Conserva lo que el panel no edita. */
export function attributesFrom(p: MetaIn & Pick<AdminProduct, 'options' | 'foreign'>): Row {
  const meta: Row = {};
  if (p.subtitle) meta.subtitle = p.subtitle;
  if (p.sku) meta.sku = p.sku;
  if (p.badge) meta.badge = p.badge;
  if (p.seo && (p.seo.title || p.seo.description || p.seo.image)) meta.seo = p.seo;
  if (p.previousSlugs?.length) meta.previousSlugs = p.previousSlugs;
  if (p.specs?.length) meta.specs = p.specs;
  const related = cleanRelated(p.related);
  if (related.length) meta.related = related;
  if (p.leadTime !== undefined && Number.isFinite(p.leadTime)) meta.leadTime = Math.max(0, Math.min(120, Math.round(p.leadTime)));
  return {
    ...(p.foreign?.rest ?? {}),
    fields: [...(p.foreign?.fields ?? []), ...fieldsFromOptions(p.options)],
    ...(Object.keys(meta).length ? { meta } : {}),
  };
}

// ---------- Precio y oferta ----------

/** Lo que se guarda: price_usd es SIEMPRE el precio vigente; si hay oferta, el precio normal va en regular_price_usd. */
export function pricingToColumns(price: number, compareAtPrice?: number) {
  if (compareAtPrice !== undefined && compareAtPrice > price && price > 0) {
    const pct = Math.min(90, Math.max(1, Math.round((1 - price / compareAtPrice) * 100)));
    return { price_usd: price, regular_price_usd: compareAtPrice, offer_percent: pct };
  }
  return { price_usd: price, regular_price_usd: null, offer_percent: null };
}

/** Si la oferta ya venció (y la base aún no la cerró) se muestra el precio normal. */
export function pricingFromRow(r: Row, now: number = Date.now()): { price: number; compareAtPrice?: number } {
  const price = Number(r.price_usd) || 0;
  const regular = r.regular_price_usd == null ? null : Number(r.regular_price_usd);
  if (regular === null) return { price };
  const ends = r.offer_ends_at ? Date.parse(String(r.offer_ends_at)) : NaN;
  if (Number.isFinite(ends) && ends <= now) return { price: regular };
  return regular > price ? { price, compareAtPrice: regular } : { price };
}

// ---------- Producto ----------

/** Fila de `products` (con `product_images` anidadas) -> producto del panel. */
export function productFromRow(r: Row, supabaseUrl: string, now: number = Date.now()): AdminProduct {
  const attrs: Row = isObj(r.attributes) ? r.attributes : {};
  const meta: Row = isObj(attrs.meta) ? attrs.meta : {};
  const { fields, meta: _meta, ...rest } = attrs;
  void _meta;
  const foreignFields = Array.isArray(fields) ? fields.filter((f) => !isChoice(f)) : [];
  const images: Img[] = (Array.isArray(r.product_images) ? [...r.product_images] : [])
    .sort((a: Row, b: Row) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((i: Row) => {
      const img: Img = { src: storageUrl(supabaseUrl, PRODUCT_BUCKET, str(i.path_full)), alt: str(i.alt) };
      if (i.path_thumb && i.path_thumb !== i.path_full) img.thumb = storageUrl(supabaseUrl, PRODUCT_BUCKET, str(i.path_thumb));
      return img;
    });
  const p: AdminProduct = {
    id: str(r.id),
    name: str(r.name),
    slug: str(r.slug),
    previousSlugs: Array.isArray(meta.previousSlugs) ? meta.previousSlugs.map(String) : [],
    ...pricingFromRow(r, now),
    categoryId: str(r.category_id),
    stock: r.stock === null || r.stock === undefined ? null : Number(r.stock),
    active: r.is_active !== false,
    images,
    options: optionsFromFields(fields),
    specs: cleanSpecs(meta.specs),
    position: Number(r.sort_order) || 0,
    updatedAt: str(r.updated_at),
    createdAt: str(r.created_at) || undefined,
  };
  if (p.compareAtPrice && p.compareAtPrice > p.price && r.offer_ends_at) {
    const ends = Date.parse(String(r.offer_ends_at));
    if (Number.isFinite(ends) && ends > now) p.offerEndsAt = new Date(ends).toISOString();
  }
  const related = cleanRelated(meta.related);
  if (related.length) p.related = related;
  if (meta.subtitle) p.subtitle = str(meta.subtitle);
  if (r.description) p.description = str(r.description);
  if (meta.sku) p.sku = str(meta.sku);
  if (meta.badge) p.badge = str(meta.badge);
  if (typeof meta.leadTime === 'number' && Number.isFinite(meta.leadTime)) p.leadTime = meta.leadTime;
  if (isObj(meta.seo)) p.seo = meta.seo as AdminProduct['seo'];
  if (foreignFields.length || Object.keys(rest).length) p.foreign = { fields: foreignFields, rest };
  return p;
}

/** Producto del panel -> una fila para la función `save_products`. */
export function productToRow(p: AdminProduct, supabaseUrl: string): Row {
  const pricing = pricingToColumns(p.price, p.compareAtPrice);
  const ends = pricing.regular_price_usd !== null && p.offerEndsAt ? Date.parse(p.offerEndsAt) : NaN;
  return {
    id: p.id,
    category_id: p.categoryId || null,
    name: p.name.trim(),
    slug: p.slug,
    description: p.description ?? '',
    ...pricing,
    offer_ends_at: Number.isFinite(ends) ? new Date(ends).toISOString() : null,
    stock: p.stock,
    is_active: p.active,
    attributes: attributesFrom(p),
    sort_order: p.position,
    images: p.images
      .filter((i) => i.src)
      .map((i) => ({
        full: storagePath(supabaseUrl, PRODUCT_BUCKET, i.src),
        thumb: i.thumb ? storagePath(supabaseUrl, PRODUCT_BUCKET, i.thumb) : '',
        alt: i.alt ?? '',
      })),
  };
}

// ---------- Categorías y colecciones ----------

export const categoryFromRow = (r: Row): Category => ({
  id: str(r.id),
  slug: str(r.slug) || undefined,
  name: str(r.name),
  parentId: r.parent_id ? str(r.parent_id) : null,
});

export function collectionFromRow(c: Row, productIds: string[]): Collection {
  return { id: str(c.id), slug: str(c.slug, str(c.id)), title: str(c.name), productIds };
}

// ---------- Pedidos ----------

/** La tabla orders solo tiene `notes`: ahí viaja también «Entrega: …». */
export function packNotes(fulfillment: string | undefined, note: string | undefined): string {
  const parts: string[] = [];
  if (fulfillment?.trim()) parts.push(`Entrega: ${fulfillment.trim()}`);
  if (note?.trim()) parts.push(note.trim());
  return parts.join('\n').slice(0, 500);
}

export function unpackNotes(notes: string | null | undefined): { fulfillment?: string; note?: string } {
  const text = (notes ?? '').trim();
  if (!text) return {};
  const m = /^Entrega: ([^\n]*)(?:\n([\s\S]*))?$/.exec(text);
  if (!m) return { note: text };
  return { fulfillment: m[1]!.trim(), note: m[2]?.trim() || undefined };
}

export function orderFromRow(r: Row, items: Row[] | undefined = r.order_items): Order {
  const { fulfillment, note } = unpackNotes(r.notes);
  const list: OrderItem[] = (items ?? []).map((i) => ({
    productId: str(i.product_id),
    name: str(i.name_snapshot),
    price: Number(i.unit_price_usd_snapshot) || 0,
    quantity: Number(i.quantity) || 1,
    selections: isObj(i.attributes_snapshot) ? (i.attributes_snapshot as Record<string, string>) : {},
  }));
  const o: Order = {
    id: str(r.id),
    code: str(r.public_code),
    customer: str(r.customer_name),
    items: list,
    total: Number(r.total_usd) || 0,
    status: str(r.status, 'pending') as OrderStatus,
    createdAt: str(r.created_at),
  };
  if (r.customer_phone) o.phone = str(r.customer_phone);
  if (fulfillment) o.fulfillment = fulfillment;
  if (note) o.note = note;
  return o;
}

// ---------- Plan ----------

/** Tu base usa basic | pro | max; el panel solo distingue básico y premium (pro y max = premium). */
export const panelPlan = (dbPlan: unknown): 'basic' | 'premium' => (dbPlan === 'pro' || dbPlan === 'max' ? 'premium' : 'basic');

// ---------- Configuración de la tienda ----------

const FONTS = ['sans', 'serif', 'rounded'];
const RATIOS = ['1 / 1', '4 / 5'];
const BG_TONES = ['pure', 'soft', 'gray'];

/** Acepta solo valores válidos; valores de versiones anteriores ('minimal', 'warm', 'night', 'overlay') se adaptan sin romper nada. */
export function sanitizeTheme(raw: unknown, fallback: ThemeConfig): ThemeConfig {
  const t: Row = isObj(raw) ? raw : {};
  const out: ThemeConfig = { ...fallback };
  if (t.preset === 'dark' || t.preset === 'night') out.preset = 'dark';
  else if (t.preset === 'light' || t.preset === 'minimal' || t.preset === 'warm') out.preset = 'light';

  if (typeof t.bgTone === 'string' && BG_TONES.includes(t.bgTone)) out.bgTone = t.bgTone as ThemeConfig['bgTone'];
  else if (t.preset === 'warm' && t.bgTone === undefined) out.bgTone = 'soft';

  if (typeof t.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.accent)) out.accent = t.accent;
  if (typeof t.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.secondaryColor)) out.secondaryColor = t.secondaryColor;
  else if (t.secondaryColor === '' || t.secondaryColor === null) delete out.secondaryColor;
  if (typeof t.headingColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.headingColor)) out.headingColor = t.headingColor;
  else if (t.headingColor === '' || t.headingColor === null) delete out.headingColor;
  if (typeof t.headerBg === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.headerBg)) out.headerBg = t.headerBg;
  else if (t.headerBg === '' || t.headerBg === null) delete out.headerBg;

  if (typeof t.radius === 'number' && t.radius >= 0 && t.radius <= 28) out.radius = t.radius;
  if (FONTS.includes(t.font)) out.font = t.font;
  if (typeof t.headingFont === 'string' && /^[a-z0-9-]{2,60}$/.test(t.headingFont)) out.headingFont = t.headingFont;
  if (typeof t.bodyFont === 'string' && /^[a-z0-9-]{2,60}$/.test(t.bodyFont)) out.bodyFont = t.bodyFont;
  if (typeof t.googleFont === 'string' && t.googleFont.length <= 60) out.googleFont = t.googleFont;
  if (RATIOS.includes(t.cardRatio)) out.cardRatio = t.cardRatio;
  if (t.cardStyle === 'boxed') out.cardStyle = 'boxed';
  else if (t.cardStyle === 'classic' || t.cardStyle === 'overlay') out.cardStyle = 'classic';
  return out;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function mergeDeep<T>(a: T, b: unknown): T {
  if (!isObj(a) || !isObj(b)) return (b === undefined ? a : (b as T));
  const out: Row = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (UNSAFE_KEYS.has(k) || v === undefined) continue;
    out[k] = isObj(out[k]) && isObj(v) ? mergeDeep(out[k], v) : v;
  }
  return out as T;
}

const CONTENT_KEYS = [
  'name', 'tagline', 'logo', 'lang', 'money', 'checkout', 'sections', 'nav', 'hero', 'banner',
  'assistant', 'about', 'highlights', 'testimonials', 'catalog', 'footer', 'home', 'merchandising', 'seo', 'pagesSeo', 'inventory', 'categoryVisuals',
] as const;

/** Solo estas claves de `content` son de plan premium (la base también las vigila: tenant_settings_plan_guard). */
export const PREMIUM_CONTENT_KEYS = ['nav', 'about', 'highlights', 'testimonials', 'catalog', 'footer', 'assistant'] as const;

const SECTION_KEYS = ['hero', 'banner', 'categories', 'collections', 'catalog', 'highlights', 'testimonials', 'about'];
/** Lista de secciones válida: textos conocidos, sin repetir (vacía está permitida: la tienda sin secciones). */
export function validSections(v: unknown): boolean {
  return Array.isArray(v) && v.every((k) => typeof k === 'string' && SECTION_KEYS.includes(k)) && new Set(v).size === v.length;
}
function validNav(v: unknown): boolean {
  return Array.isArray(v) && v.every((l) => isObj(l) && typeof l.label === 'string' && typeof l.href === 'string');
}

export interface RateInfo {
  rate: number | null;
  origin?: string;
  date?: string;
}

/** tenants + tenant_settings + tasa del día -> configuración que usan el panel y la tienda. */
export function configFromRows(args: {
  slug: string;
  tenantName: string;
  settings: Row | null | undefined;
  rate: RateInfo | null | undefined;
  defaults: StoreConfig;
}): StoreConfig {
  const { slug, tenantName, settings, rate, defaults } = args;
  const content: Row = isObj(settings?.content) && settings!.content.v === 2 ? settings!.content : {};
  let cfg: Row = { ...defaults };
  for (const k of CONTENT_KEYS) if (content[k] !== undefined) cfg[k] = mergeDeep(cfg[k], content[k]);
  const out = cfg as StoreConfig;
  // Listas guardadas con un formato desconocido (p. ej. de una versión anterior) NO deben dejar la tienda en blanco:
  // si algo no es válido se usa la lista por defecto completa.
  if (!validSections(out.sections)) out.sections = [...defaults.sections];
  // Redes y visuales de categorías: se limpian al leer (enlaces seguros, sin entradas rotas).
  out.about = { ...out.about, socials: normalizeSocials(out.about?.socials) };
  out.footer = { ...out.footer, socials: normalizeSocials(out.footer?.socials) };
  out.merchandising = normalizeMerchandising(out.merchandising);
  if (!out.categoryVisuals || typeof out.categoryVisuals !== 'object' || Array.isArray(out.categoryVisuals)) out.categoryVisuals = {};
  if (!validNav(out.nav)) out.nav = structuredClone(defaults.nav);
  out.slug = slug;
  out.name = str(content.name) || tenantName || defaults.name;
  out.theme = sanitizeTheme(settings?.theme, defaults.theme);
  out.checkout = { ...out.checkout, phone: str(settings?.whatsapp_number) };
  out.assistant = { ...out.assistant, knowledge: str(settings?.ai_info) };
  if (typeof out.assistant.personality === 'string') {
    const cleanP = out.assistant.personality.trim().slice(0, 600);
    if (cleanP) out.assistant.personality = cleanP;
    else delete out.assistant.personality;
  }
  if (out.assistant.avatar) {
    const safeSrc = safeCssBgUrl(out.assistant.avatar.src);
    if (safeSrc) out.assistant.avatar = { src: safeSrc, alt: str(out.assistant.avatar.alt) };
    else delete out.assistant.avatar;
  }

  const mode: 'auto' | 'manual' = settings?.rate_mode === 'manual' ? 'manual' : 'auto';
  const showBs = settings?.show_bs !== false;
  const value = rate?.rate && rate.rate > 0 ? Number(rate.rate) : 0;
  const symbol = str(content.money?.secondary?.symbol) || defaults.money.secondary?.symbol || 'Bs';
  out.money = { ...out.money, secondary: undefined };
  if (showBs && value > 0) {
    out.money.secondary = {
      symbol,
      rate: value,
      mode,
      source: rate?.origin,
      updatedAt: mode === 'manual' ? str(settings?.updated_at) || undefined : rate?.date || undefined,
    };
  }
  return out;
}

const digits = (v: string) => v.replace(/\D/g, '');

/**
 * Configuración del panel -> columnas de tenant_settings.
 * `raw` = lo que había guardado (para no pisar lo que el plan no deja cambiar).
 */
export function settingsFromConfig(
  config: StoreConfig,
  ctx: { premium: boolean; rawContent: Row; rawTheme: Row },
): Row {
  const { slug: _slug, theme, checkout, assistant, money, ...rest } = config;
  void _slug;
  const content: Row = { v: 2 };
  for (const k of CONTENT_KEYS) {
    if (k === 'checkout' || k === 'assistant' || k === 'money') continue;
    const v = (rest as Row)[k];
    if (v !== undefined) content[k] = structuredClone(v);
  }
  content.money = {
    locale: money.locale,
    symbol: money.symbol,
    ...(money.currency ? { currency: money.currency } : {}),
    ...(money.secondary ? { secondary: { symbol: money.secondary.symbol } } : {}),
  };
  const { phone, ...checkoutRest } = checkout;
  content.checkout = structuredClone(checkoutRest);
  const { knowledge, ...assistantRest } = assistant;
  content.assistant = structuredClone(assistantRest);

  let themeOut: Row = structuredClone(theme) as Row;
  if (!ctx.premium) {
    // Plan básico: solo cambia lo permitido; el resto queda exactamente como estaba en la base.
    themeOut = { ...ctx.rawTheme, accent: theme.accent };
    for (const k of PREMIUM_CONTENT_KEYS) {
      if (ctx.rawContent[k] === undefined) delete content[k];
      else content[k] = ctx.rawContent[k];
    }
    const rawHome: Row = isObj(ctx.rawContent.home) ? ctx.rawContent.home : {};
    content.home = { ...rawHome, news: !!config.home?.news, offers: !!config.home?.offers };
  }

  const num = digits(phone);
  const sec = money.secondary;
  const manualOk = sec?.mode === 'manual' && sec.rate > 0;
  const out: Row = {
    whatsapp_number: /^[0-9]{8,15}$/.test(num) ? num : null,
    show_bs: !!sec,
    rate_mode: manualOk ? 'manual' : 'auto',
    theme: themeOut,
    content,
  };
  if (manualOk) out.manual_rate = sec!.rate;
  if (ctx.premium) out.ai_info = knowledge.trim() ? knowledge.trim().slice(0, 1500) : null;
  return out;
}
