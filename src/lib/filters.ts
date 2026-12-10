import type { Category, Filters, MerchandisingConfig, Product, SortId } from '../types.ts';
import { sortProductsByStrategyStable } from './merchandising.ts';

export const DEFAULT_FILTERS: Filters = {
  category: 'all',
  query: '',
  minPrice: null,
  maxPrice: null,
  onlyOffers: false,
  onlyInStock: false,
  sort: 'featured',
};

export const SORT_OPTIONS: { id: SortId; label: string }[] = [
  { id: 'featured', label: 'Recomendados' },
  { id: 'price-asc', label: 'Menor precio' },
  { id: 'price-desc', label: 'Mayor precio' },
  { id: 'name-asc', label: 'Nombre A–Z' },
];

const SORT_IDS = new Set<string>(SORT_OPTIONS.map((o) => o.id));

/** Elimina tildes/diacríticos preservando mayúsculas. */
export function stripDiacritics(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Minúsculas y sin tildes: "Camiseta Ñandú" -> "camiseta nandu". */
export function normalizeText(value: unknown): string {
  return stripDiacritics(value).toLowerCase().trim();
}

/** Convierte un texto en slug URL/archivo seguro: "Camiseta Ñandú" -> "camiseta-nandu". */
export function slugifyText(value: unknown, maxLength = 60, fallback = ''): string {
  const slug = normalizeText(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength);
  return slug || fallback;
}

/** Divide una búsqueda en palabras normalizadas listas para filtrar. */
export function queryWords(query: string): string[] {
  const normalized = normalizeText(query);
  return normalized ? normalized.split(/\s+/) : [];
}

/** Comprueba si todas las palabras buscadas aparecen en los campos dados (sin tildes ni mayúsculas). */
export function matchesWords(words: readonly string[], fields: ReadonlyArray<unknown>): boolean {
  if (words.length === 0) return true;
  const haystack = normalizeText(fields.filter(Boolean).join(' '));
  return words.every((word) => haystack.includes(word));
}

export function matchesQuery(query: string, fields: ReadonlyArray<unknown>): boolean {
  return matchesWords(queryWords(query), fields);
}

export function categoryLabel(categories: readonly Category[], id: string): string {
  if (id === 'offers') return 'Ofertas';
  return categories.find((c) => c.id === id)?.name ?? id;
}

export function isOfferExpired(offerEndsAt: string | undefined, now: number = Date.now()): boolean {
  if (!offerEndsAt) return false;
  const t = Date.parse(offerEndsAt);
  return Number.isFinite(t) && t <= now;
}

export function isOnSale(
  product: Pick<Product, 'price' | 'compareAtPrice' | 'offerEndsAt'>,
  now: number = Date.now(),
): boolean {
  return (
    typeof product.compareAtPrice === 'number' &&
    product.compareAtPrice > product.price &&
    !isOfferExpired(product.offerEndsAt, now)
  );
}

// ---------- Categorías con jerarquía ----------

/** Devuelve el id de la categoría y de todas sus descendientes (hijas, nietas...). */
export function descendantIds(categories: Category[], rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  // Se repite hasta que no aparezcan más hijas. Protege contra ciclos porque usa un Set.
  while (changed) {
    changed = false;
    for (const cat of categories) {
      if (cat.parentId && result.has(cat.parentId) && !result.has(cat.id)) {
        result.add(cat.id);
        changed = true;
      }
    }
  }
  return result;
}

/** Texto de la URL de una categoría: su `slug`, o el id si no tiene. */
export const categorySlug = (c: Pick<Category, 'id' | 'slug'>): string => c.slug || c.id;

export interface CategoryNode {
  id: string;
  slug: string;
  name: string;
  description?: string;
  icon?: string;
  /** Productos en esta categoría y todas sus descendientes. */
  count: number;
  children: CategoryNode[];
}

/**
 * Árbol de categorías sin ramas vacías (una categoría sin productos no satura el filtro).
 * Las categorías cuyo padre no existe se tratan como padres.
 */
export function buildCategoryTree(categories: Category[], products: Product[]): CategoryNode[] {
  const known = new Set(categories.map((c) => c.id));
  const countFor = (id: string) => {
    const ids = descendantIds(categories, id);
    return products.filter((p) => ids.has(p.categoryId)).length;
  };

  const build = (parentId: string | null, depth: number): CategoryNode[] => {
    if (depth > 6) return [];
    const level = categories.filter((c) =>
      parentId === null ? c.parentId === null || !known.has(c.parentId) : c.parentId === parentId,
    );
    return level
      .map((c) => ({
        id: c.id,
        slug: categorySlug(c),
        name: c.name,
        description: c.description,
        icon: c.icon,
        count: countFor(c.id),
        children: build(c.id, depth + 1),
      }))
      .filter((node) => node.count > 0);
  };

  return build(null, 0);
}

/** Busca un nodo del árbol por id (en cualquier nivel). */
export function findNode(tree: CategoryNode[], id: string): CategoryNode | undefined {
  for (const node of tree) {
    if (node.id === id) return node;
    const inner = findNode(node.children, id);
    if (inner) return inner;
  }
  return undefined;
}

/**
 * Página de una categoría: la categoría, sus productos (incluye subcategorías) y sus subcategorías con productos.
 * Devuelve null si no existe o no tiene productos (la página da 404 y no entra al mapa del sitio).
 */
export function categoryPage(categories: Category[], products: Product[], slug: string | undefined) {
  const category = categories.find((c) => categorySlug(c) === slug);
  if (!category) return null;
  const ids = descendantIds(categories, category.id);
  const items = products.filter((p) => ids.has(p.categoryId));
  if (items.length === 0) return null;
  const node = findNode(buildCategoryTree(categories, products), category.id);
  return { category, items, children: node?.children ?? [] };
}

// ---------- Filtrado y orden ----------

export function priceBounds(products: Product[]): { min: number; max: number } {
  if (products.length === 0) return { min: 0, max: 0 };
  const prices = products.map((p) => p.price);
  return { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) };
}

export interface PriceBin {
  from: number;
  to: number;
  count: number;
  /** Altura porcentual (0–100) relativa al tramo con más productos. */
  heightPct: number;
  /** Indica si este tramo cae dentro del rango [min, max] activo. */
  inRange: boolean;
}

export interface PriceHistogram {
  min: number;
  max: number;
  effectiveMin: number;
  effectiveMax: number;
  bins: PriceBin[];
  maxCount: number;
  totalCount: number;
  inRangeCount: number;
}

/**
 * Agrupa productos en tramos uniformes de precio para dibujar el histograma del filtro.
 * El rango [min, max] se adapta al conjunto recibido (toda la tienda o la categoría activa).
 */
export function buildPriceHistogram(
  products: Product[],
  minPrice: number | null,
  maxPrice: number | null,
  maxBins = 18,
): PriceHistogram {
  const { min, max } = priceBounds(products);
  if (products.length === 0) {
    return {
      min: 0,
      max: 0,
      effectiveMin: 0,
      effectiveMax: 0,
      bins: [],
      maxCount: 0,
      totalCount: 0,
      inRangeCount: 0,
    };
  }

  const rawMin = minPrice === null ? min : Math.max(min, Math.min(max, minPrice));
  const rawMax = maxPrice === null ? max : Math.max(min, Math.min(max, maxPrice));
  const effectiveMin = Math.min(rawMin, rawMax);
  const effectiveMax = Math.max(rawMin, rawMax);
  const span = max - min;
  const inRangeCount = products.filter((p) => p.price >= effectiveMin && p.price <= effectiveMax).length;

  if (span <= 0) {
    return {
      min,
      max,
      effectiveMin: min,
      effectiveMax: max,
      bins: [
        {
          from: min,
          to: max,
          count: products.length,
          heightPct: 100,
          inRange: true,
        },
      ],
      maxCount: products.length,
      totalCount: products.length,
      inRangeCount: products.length,
    };
  }

  const binCount = span < maxBins ? Math.max(4, Math.min(maxBins, Math.ceil(span))) : maxBins;
  const step = span / binCount;
  const counts = Array.from({ length: binCount }, () => 0);

  for (const product of products) {
    const rawIndex = Math.floor((product.price - min) / step);
    const index = Math.max(0, Math.min(binCount - 1, rawIndex));
    counts[index]! += 1;
  }

  const maxCount = Math.max(1, ...counts);
  const eps = 1e-6;
  const bins: PriceBin[] = counts.map((count, index) => {
    const from = min + index * step;
    const to = index === binCount - 1 ? max : min + (index + 1) * step;
    const inRange = to >= effectiveMin - eps && from <= effectiveMax + eps;
    return {
      from,
      to,
      count,
      heightPct: count === 0 ? 0 : Math.max(18, Math.round((count / maxCount) * 100)),
      inRange,
    };
  });

  return {
    min,
    max,
    effectiveMin,
    effectiveMax,
    bins,
    maxCount,
    totalCount: products.length,
    inRangeCount,
  };
}

/** Normaliza un par (min, max) respecto a los límites reales: vuelve `null` al tocar los extremos. */
export function normalizePriceRange(
  nextMin: number | null,
  nextMax: number | null,
  bounds: { min: number; max: number },
): { minPrice: number | null; maxPrice: number | null } {
  if (bounds.max <= bounds.min) return { minPrice: null, maxPrice: null };
  let minVal = nextMin !== null && Number.isFinite(nextMin) ? Math.max(bounds.min, Math.min(bounds.max, nextMin)) : null;
  let maxVal = nextMax !== null && Number.isFinite(nextMax) ? Math.max(bounds.min, Math.min(bounds.max, nextMax)) : null;

  if (minVal !== null && minVal <= bounds.min) minVal = null;
  if (maxVal !== null && maxVal >= bounds.max) maxVal = null;

  if (minVal !== null && maxVal !== null && minVal > maxVal) {
    return { minPrice: maxVal, maxPrice: minVal };
  }
  return { minPrice: minVal, maxPrice: maxVal };
}

export function filterByPriceRange(
  products: readonly Product[],
  minPrice: number | null,
  maxPrice: number | null,
): Product[] {
  if (minPrice === null && maxPrice === null) return [...products];
  return products.filter(
    (p) => (minPrice === null || p.price >= minPrice) && (maxPrice === null || p.price <= maxPrice),
  );
}

export function filterProducts(
  products: Product[],
  categories: Category[],
  filters: Filters,
  merchandising?: Partial<MerchandisingConfig> | null,
  now: number = Date.now(),
): Product[] {
  const words = queryWords(filters.query);
  const categoryIds =
    filters.category !== 'all' && filters.category !== 'offers'
      ? descendantIds(categories, filters.category)
      : null;
  const wantsOffers = filters.onlyOffers || filters.category === 'offers';

  const list = products.filter((p) => {
    if (categoryIds && !categoryIds.has(p.categoryId)) return false;
    if (wantsOffers && !isOnSale(p, now)) return false;
    if (filters.onlyInStock && !p.inStock) return false;
    if (filters.minPrice !== null && p.price < filters.minPrice) return false;
    if (filters.maxPrice !== null && p.price > filters.maxPrice) return false;
    if (words.length === 0) return true;

    const optionText = (p.options ?? [])
      .flatMap((o) => [o.name, ...o.values.map((v) => v.label)])
      .join(' ');
    // Cada palabra escrita debe aparecer: "taza blanca" encuentra "Taza de cerámica blanca".
    return matchesWords(words, [p.name, p.subtitle, p.description, optionText]);
  });

  const sorted = [...list];
  if (filters.sort === 'price-asc') return sorted.sort((a, b) => a.price - b.price);
  if (filters.sort === 'price-desc') return sorted.sort((a, b) => b.price - a.price);
  if (filters.sort === 'name-asc') return sorted.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return sortProductsByStrategyStable(sorted, { merchandising, now });
}

/** Calcula los resultados y el histograma/límites de precio en una sola pasada de filtrado. */
export function resolveCatalogView(
  products: Product[],
  categories: Category[],
  filters: Filters,
  merchandising?: Partial<MerchandisingConfig> | null,
  now: number = Date.now(),
): { pricePool: Product[]; bounds: { min: number; max: number }; results: Product[] } {
  const basePool = filterProducts(products, categories, { ...filters, minPrice: null, maxPrice: null }, merchandising, now);
  let pricePool = basePool;
  if (pricePool.length === 0) {
    const catPool = filterProducts(
      products,
      categories,
      {
        ...DEFAULT_FILTERS,
        category: filters.category,
        onlyOffers: filters.onlyOffers,
        onlyInStock: filters.onlyInStock,
      },
      merchandising,
      now,
    );
    pricePool = catPool.length > 0 ? catPool : products;
  }
  return {
    pricePool,
    bounds: priceBounds(pricePool),
    results: filterByPriceRange(basePool, filters.minPrice, filters.maxPrice),
  };
}

export interface SearchPreview {
  items: Product[];
  total: number;
  hasQuery: boolean;
}

/** Previsualización instantánea para el buscador móvil de la tienda pública. */
export function searchCatalogPreview(
  products: Product[],
  categories: Category[],
  query: string,
  limit = 8,
  merchandising?: Partial<MerchandisingConfig> | null,
  now: number = Date.now(),
): SearchPreview {
  const trimmed = query.trim();
  if (!trimmed) {
    const inStock = sortProductsByStrategyStable(products.filter((p) => p.inStock), { merchandising, now });
    const pool = inStock.length > 0 ? inStock : sortProductsByStrategyStable(products, { merchandising, now });
    return { items: pool.slice(0, Math.min(limit, 4)), total: products.length, hasQuery: false };
  }
  const matches = filterProducts(products, categories, { ...DEFAULT_FILTERS, query: trimmed }, merchandising, now);
  return { items: matches.slice(0, limit), total: matches.length, hasQuery: true };
}

/** Cuántos filtros están activos (para el numerito del botón "Filtros"). */
export function countActiveFilters(filters: Filters): number {
  let count = 0;
  if (filters.category !== 'all') count += 1;
  if (filters.minPrice !== null || filters.maxPrice !== null) count += 1;
  if (filters.onlyOffers) count += 1;
  if (filters.onlyInStock) count += 1;
  if (filters.sort !== 'featured') count += 1;
  return count;
}

// ---------- URL <-> filtros (para compartir enlaces como /?categoria=hogar) ----------

export function filtersFromParams(params: URLSearchParams, categories: Category[]): Filters {
  const filters: Filters = { ...DEFAULT_FILTERS };

  const cat = params.get('categoria');
  if (cat === 'offers' || (cat && categories.some((c) => c.id === cat))) filters.category = cat;

  const q = params.get('q');
  if (q) filters.query = q.slice(0, 80);

  const min = Number(params.get('min'));
  const max = Number(params.get('max'));
  if (params.get('min') && Number.isFinite(min) && min >= 0) filters.minPrice = min;
  if (params.get('max') && Number.isFinite(max) && max >= 0) filters.maxPrice = max;

  filters.onlyOffers = params.get('ofertas') === '1';
  filters.onlyInStock = params.get('stock') === '1';

  const sort = params.get('orden');
  if (sort === 'best-selling' || sort === 'mas-vendidos') filters.sort = 'featured';
  else if (sort && SORT_IDS.has(sort)) filters.sort = sort as SortId;
  return filters;
}

export function filtersToParams(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.category !== 'all') params.set('categoria', filters.category);
  if (filters.query.trim()) params.set('q', filters.query.trim());
  if (filters.minPrice !== null) params.set('min', String(filters.minPrice));
  if (filters.maxPrice !== null) params.set('max', String(filters.maxPrice));
  if (filters.onlyOffers) params.set('ofertas', '1');
  if (filters.onlyInStock) params.set('stock', '1');
  if (filters.sort !== 'featured') params.set('orden', filters.sort);
  return params;
}
