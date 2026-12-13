import { deepClone } from './clone.ts';
import type { AdminProduct, ChangeEvent, ProductDraft, ProductPatch } from '../admin/types.ts';
import type { Product } from '../types.ts';
import { isOfferExpired, isOnSale, matchesWords, queryWords, slugifyText } from './filters.ts';

/** "Camiseta Básica Ñandú" -> "camiseta-basica-nandu" */
export function slugify(text: string): string {
  return slugifyText(text, 60, 'producto');
}

/** Slug único dentro de la tienda: si "taza" existe, devuelve "taza-2", "taza-3"… */
export function uniqueSlug(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const root = slugify(base);
  if (!taken.has(root)) return root;
  let n = 2;
  while (taken.has(`${root}-${n}`)) n += 1;
  return `${root}-${n}`;
}

/**
 * Cambio del enlace (slug) de un producto. El enlace viejo NO se pierde: pasa a `previousSlugs`
 * y la tienda redirige (301) a quien entre por él, así Google y los clientes no encuentran un 404.
 * `taken` = enlaces de OTROS productos (actuales y anteriores).
 */
export function applySlugChange(
  existing: { slug: string; previousSlugs?: string[] },
  requested: string | undefined,
  taken: Iterable<string>,
): { slug: string; previousSlugs: string[] } {
  const wanted = (requested ?? '').trim();
  const previous = existing.previousSlugs ?? [];
  if (!wanted || slugify(wanted) === existing.slug) return { slug: existing.slug, previousSlugs: previous };
  const slug = uniqueSlug(wanted, taken);
  return {
    slug,
    previousSlugs: [...new Set([...previous, existing.slug])].filter((s) => s !== slug),
  };
}

/**
 * Convierte lo que se escribe en un campo de precio a número.
 * Acepta "12,50", "12.50", "$ 1.234,50", "1,234.50". Devuelve null si no es válido.
 */
export function parsePrice(input: string | number | null | undefined): number | null {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? round2(input) : null;
  let t = String(input ?? '').replace(/[^\d.,]/g, '');
  if (!t) return null;
  const lastComma = t.lastIndexOf(',');
  const lastDot = t.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // El separador que aparece al final es el decimal.
    t = lastComma > lastDot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (lastComma > -1) {
    // Una sola coma: decimal si tiene 1-2 cifras detrás ("12,5"), miles si tiene 3 ("1,234").
    const decimals = t.length - lastComma - 1;
    t = decimals === 3 && t.indexOf(',') === lastComma ? t.replace(',', '') : t.replace(',', '.');
  } else if (lastDot > -1) {
    // Solo puntos: "1.500" y "1.234.567" son miles (así se escribe en Venezuela); "12.5" y "0.125" son decimales.
    const decimals = t.length - lastDot - 1;
    if (t.indexOf('.') !== lastDot || (decimals === 3 && /^[1-9]\d{0,2}\./.test(t))) t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Stock desde un campo de texto: "" = sin control (null), "5" = 5. */
export function parseStock(input: string | number | null | undefined): number | null | undefined {
  if (input === null || input === undefined || String(input).trim() === '') return null;
  const n = Number(input);
  if (!Number.isInteger(n) || n < 0 || n > 999999) return undefined; // undefined = inválido
  return n;
}

export interface ProductErrors {
  name?: string;
  price?: string;
  compareAtPrice?: string;
  stock?: string;
  categoryId?: string;
}

export function validateProduct(draft: ProductDraft): { valid: boolean; errors: ProductErrors } {
  const errors: ProductErrors = {};
  if (draft.name.trim().length < 2) errors.name = 'Escribe el nombre del producto.';
  if (!Number.isFinite(draft.price) || draft.price < 0) errors.price = 'Escribe un precio válido.';
  if (draft.compareAtPrice !== undefined && draft.compareAtPrice !== null) {
    if (!(draft.compareAtPrice > draft.price)) {
      errors.compareAtPrice = 'El precio anterior debe ser mayor que el precio actual (o déjalo vacío).';
    }
  }
  if (draft.stock !== null && (!Number.isInteger(draft.stock) || draft.stock < 0)) {
    errors.stock = 'El stock debe ser un número entero (o vacío si no controlas stock).';
  }
  if (!draft.categoryId) errors.categoryId = 'Elige una categoría.';
  return { valid: Object.keys(errors).length === 0, errors };
}

export function emptyDraft(categoryId = ''): ProductDraft {
  return {
    name: '', subtitle: '', description: '', sku: '', price: 0, compareAtPrice: undefined,
    offerEndsAt: undefined, categoryId, stock: null, active: true, badge: '', images: [], options: [], specs: [], related: [],
  };
}

export function draftFromProduct(p: AdminProduct): ProductDraft {
  const { slug, position, updatedAt, createdAt, ...rest } = p;
  void position; void updatedAt; void createdAt;
  return deepClone({ ...rest, slug });
}

/** Producto del panel -> producto de la tienda pública. */
export function toStorefrontProduct(p: AdminProduct, now: number = Date.now()): Product {
  const images = p.images.length ? p.images : [{ src: '', alt: p.name }];
  const hasCmp = typeof p.compareAtPrice === 'number' && p.compareAtPrice > p.price;
  const expired = hasCmp && isOfferExpired(p.offerEndsAt, now);
  const effectivePrice = expired ? p.compareAtPrice! : p.price;
  const effectiveCompare = hasCmp && !expired ? p.compareAtPrice : undefined;
  const effectiveOfferEndsAt = effectiveCompare && p.offerEndsAt ? p.offerEndsAt : undefined;
  return {
    id: p.id,
    slug: p.slug,
    previousSlugs: p.previousSlugs?.length ? p.previousSlugs : undefined,
    seo: p.seo,
    createdAt: p.createdAt,
    name: p.name,
    subtitle: p.subtitle || undefined,
    description: p.description || undefined,
    price: effectivePrice,
    compareAtPrice: effectiveCompare,
    offerEndsAt: effectiveOfferEndsAt,
    image: { src: images[0]!.thumb || images[0]!.src, alt: images[0]!.alt },
    gallery: images.map(({ src, alt }) => ({ src, alt })),
    categoryId: p.categoryId,
    inStock: p.stock === null || p.stock > 0,
    stock: p.stock,
    options: p.options.length ? p.options : undefined,
    specs: p.specs.length ? p.specs : undefined,
    related: p.related?.length ? p.related : undefined,
  };
}

// ---------- Cambios rápidos y en lote ----------

/** Suma o resta stock sin bajar de 0. Si el producto no controla stock (null), parte de 0. */
export function adjustStock(current: number | null, delta: number): number {
  return Math.max(0, Math.min(999999, (current ?? 0) + delta));
}

export { isOnSale as isOnOffer } from './filters.ts';

export function offerPercentOf(
  product: Pick<AdminProduct, 'price' | 'compareAtPrice' | 'offerEndsAt'>,
  now: number = Date.now(),
): number | null {
  if (!isOnSale(product, now) || !product.compareAtPrice || product.compareAtPrice <= 0) return null;
  const pct = Math.round((1 - product.price / product.compareAtPrice) * 100);
  return pct >= 1 ? pct : null;
}

/** Convierte una fecha `YYYY-MM-DD` (fin del día local 23:59:59) o ISO en ISO UTC; vacío -> undefined. */
export function normalizeOfferEndInput(raw: string | undefined | null): string | undefined {
  const clean = (raw ?? '').trim();
  if (!clean) return undefined;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (dateOnly) {
    const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 23, 59, 59, 999);
    return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
  }
  const t = Date.parse(clean);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

/** ISO -> `YYYY-MM-DD` en hora local para `<input type="date">`. */
export function toOfferDateInputValue(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatOfferEndsShort(iso: string | undefined, locale = 'es'): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return `Hasta ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d)}`;
}

export type BulkAction =
  | { kind: 'activate'; value: boolean }
  | { kind: 'category'; categoryId: string }
  | { kind: 'price-percent'; percent: number }
  | { kind: 'offer-apply'; discountPercent: number; offerEndsAt?: string }
  | { kind: 'offer-deadline'; offerEndsAt?: string }
  | { kind: 'offer-clear' }
  | { kind: 'stock-set'; stock: number | null }
  | { kind: 'stock-add'; amount: number };

/** Calcula el cambio que corresponde a UN producto dentro de una acción en lote. */
export function bulkPatchFor(product: AdminProduct, action: BulkAction): ProductPatch {
  switch (action.kind) {
    case 'activate':
      return { active: action.value };
    case 'category':
      return { categoryId: action.categoryId };
    case 'price-percent': {
      const price = round2(product.price * (1 + action.percent / 100));
      const patch: ProductPatch = { price: Math.max(0, price) };
      // Si el precio nuevo alcanza o supera al "antes", la oferta deja de tener sentido.
      if (product.compareAtPrice !== undefined && product.compareAtPrice <= patch.price!) {
        patch.compareAtPrice = undefined;
        patch.offerEndsAt = undefined;
      }
      return patch;
    }
    case 'offer-apply': {
      const pct = Math.max(1, Math.min(90, Math.round(action.discountPercent * 100) / 100));
      // Parte siempre del precio regular si el producto ya estaba rebajado (evita doble descuento).
      const regular = product.compareAtPrice && product.compareAtPrice > product.price ? product.compareAtPrice : product.price;
      if (!(regular > 0)) return {};
      const nextPrice = Math.max(0.01, round2(regular * (1 - pct / 100)));
      if (!(nextPrice < regular)) return {};
      return {
        price: nextPrice,
        compareAtPrice: regular,
        offerEndsAt: action.offerEndsAt || undefined,
      };
    }
    case 'offer-deadline': {
      if (!(product.compareAtPrice && product.compareAtPrice > product.price)) return {};
      return { offerEndsAt: action.offerEndsAt || undefined };
    }
    case 'offer-clear': {
      const restored = product.compareAtPrice && product.compareAtPrice > product.price ? product.compareAtPrice : product.price;
      return {
        price: restored,
        compareAtPrice: undefined,
        offerEndsAt: undefined,
      };
    }
    case 'stock-set':
      return { stock: action.stock };
    case 'stock-add':
      return { stock: adjustStock(product.stock, action.amount) };
  }
}

// ---------- Listado: búsqueda, filtros y orden ----------

export type StockFilter = 'all' | 'offers' | 'low' | 'out' | 'inactive';
export type ProductSort = 'position' | 'name' | 'price-asc' | 'price-desc' | 'stock-asc' | 'updated';

export interface ProductListQuery {
  query: string;
  categoryIds: Set<string> | null;
  filter: StockFilter;
  sort: ProductSort;
}

export const LOW_STOCK_LIMIT = 5;

export const isOut = (p: AdminProduct) => p.stock !== null && p.stock <= 0;
export const isLow = (p: AdminProduct) => p.stock !== null && p.stock > 0 && p.stock <= LOW_STOCK_LIMIT;

export function queryProducts(products: AdminProduct[], q: ProductListQuery, now: number = Date.now()): AdminProduct[] {
  const words = queryWords(q.query);
  const list = products.filter((p) => {
    if (q.categoryIds && !q.categoryIds.has(p.categoryId)) return false;
    if (q.filter === 'offers' && !isOnSale(p, now)) return false;
    if (q.filter === 'low' && !isLow(p)) return false;
    if (q.filter === 'out' && !isOut(p)) return false;
    if (q.filter === 'inactive' && p.active) return false;
    return matchesWords(words, [p.name, p.sku, p.subtitle]);
  });
  const sorted = [...list];
  const by: Record<ProductSort, (a: AdminProduct, b: AdminProduct) => number> = {
    position: (a, b) => a.position - b.position,
    name: (a, b) => a.name.localeCompare(b.name, 'es'),
    'price-asc': (a, b) => a.price - b.price,
    'price-desc': (a, b) => b.price - a.price,
    // Sin control de stock (null) al final.
    'stock-asc': (a, b) => (a.stock ?? Infinity) - (b.stock ?? Infinity),
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  };
  return sorted.sort(by[q.sort]);
}

// ---------- Tiempo real: aplicar un cambio recibido a la lista local ----------

/**
 * Aplica un evento (de otro usuario/dispositivo) a la lista. Ignora eventos más viejos
 * que lo que ya tenemos, para que un mensaje atrasado no deshaga un cambio reciente.
 */
export function applyChange<T extends { id: string; updatedAt?: string }>(
  list: T[],
  event: ChangeEvent<T>,
): T[] {
  if (event.type === 'delete') return list.filter((r) => r.id !== event.id);
  const index = list.findIndex((r) => r.id === event.row.id);
  if (index === -1) return [...list, event.row];
  const current = list[index]!;
  if (current.updatedAt && event.row.updatedAt && event.row.updatedAt < current.updatedAt) return list;
  const copy = [...list];
  copy[index] = event.row;
  return copy;
}
