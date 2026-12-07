import { deepClone } from './clone.ts';
import type { AdminProduct, ChangeEvent, ProductDraft, ProductPatch } from '../admin/types.ts';
import type { Product } from '../types.ts';
import { normalizeText } from './filters.ts';

/** "Camiseta Básica Ñandú" -> "camiseta-basica-nandu" */
export function slugify(text: string): string {
  return (
    normalizeText(text)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'producto'
  );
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
    categoryId, stock: null, active: true, badge: '', images: [], options: [], specs: [], related: [],
  };
}

export function draftFromProduct(p: AdminProduct): ProductDraft {
  const { slug, position, updatedAt, createdAt, ...rest } = p;
  void position; void updatedAt; void createdAt;
  return deepClone({ ...rest, slug });
}

/** Producto del panel -> producto de la tienda pública. */
export function toStorefrontProduct(p: AdminProduct): Product {
  const images = p.images.length ? p.images : [{ src: '', alt: p.name }];
  return {
    id: p.id,
    slug: p.slug,
    previousSlugs: p.previousSlugs?.length ? p.previousSlugs : undefined,
    seo: p.seo,
    createdAt: p.createdAt,
    name: p.name,
    subtitle: p.subtitle || undefined,
    description: p.description || undefined,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    image: { src: images[0]!.thumb || images[0]!.src, alt: images[0]!.alt },
    gallery: images.map(({ src, alt }) => ({ src, alt })),
    categoryId: p.categoryId,
    badge: p.badge || undefined,
    inStock: p.stock === null || p.stock > 0,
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

export type BulkAction =
  | { kind: 'activate'; value: boolean }
  | { kind: 'category'; categoryId: string }
  | { kind: 'price-percent'; percent: number }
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
      }
      return patch;
    }
    case 'stock-set':
      return { stock: action.stock };
    case 'stock-add':
      return { stock: adjustStock(product.stock, action.amount) };
  }
}

// ---------- Listado: búsqueda, filtros y orden ----------

export type StockFilter = 'all' | 'low' | 'out' | 'inactive';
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

export function queryProducts(products: AdminProduct[], q: ProductListQuery): AdminProduct[] {
  const words = normalizeText(q.query).split(/\s+/).filter(Boolean);
  const list = products.filter((p) => {
    if (q.categoryIds && !q.categoryIds.has(p.categoryId)) return false;
    if (q.filter === 'low' && !isLow(p)) return false;
    if (q.filter === 'out' && !isOut(p)) return false;
    if (q.filter === 'inactive' && p.active) return false;
    if (words.length === 0) return true;
    const hay = normalizeText([p.name, p.sku, p.subtitle, p.badge].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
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
