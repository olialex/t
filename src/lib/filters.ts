import type { Category, Filters, Product, SortId } from '../types.ts';
import { sortByBestSelling } from './best-sellers.ts';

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
  { id: 'featured', label: 'Más vendidos' },
  { id: 'price-asc', label: 'Menor precio' },
  { id: 'price-desc', label: 'Mayor precio' },
  { id: 'name-asc', label: 'Nombre A–Z' },
];

const SORT_IDS = new Set<string>(SORT_OPTIONS.map((o) => o.id));

/** Minúsculas y sin tildes: "Camiseta Ñandú" -> "camiseta nandu". */
export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function isOnSale(product: Product): boolean {
  return typeof product.compareAtPrice === 'number' && product.compareAtPrice > product.price;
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

export function filterProducts(
  products: Product[],
  categories: Category[],
  filters: Filters,
): Product[] {
  const query = normalizeText(filters.query);
  const categoryIds =
    filters.category !== 'all' && filters.category !== 'offers'
      ? descendantIds(categories, filters.category)
      : null;
  const wantsOffers = filters.onlyOffers || filters.category === 'offers';

  const list = products.filter((p) => {
    if (categoryIds && !categoryIds.has(p.categoryId)) return false;
    if (wantsOffers && !isOnSale(p)) return false;
    if (filters.onlyInStock && !p.inStock) return false;
    if (filters.minPrice !== null && p.price < filters.minPrice) return false;
    if (filters.maxPrice !== null && p.price > filters.maxPrice) return false;
    if (!query) return true;

    const optionText = (p.options ?? [])
      .flatMap((o) => [o.name, ...o.values.map((v) => v.label)])
      .join(' ');
    const haystack = normalizeText(
      [p.name, p.subtitle, p.description, p.badge, optionText].filter(Boolean).join(' '),
    );
    // Cada palabra escrita debe aparecer: "taza blanca" encuentra "Taza de cerámica blanca".
    return query.split(/\s+/).every((word) => haystack.includes(word));
  });

  const sorted = [...list];
  if (filters.sort === 'price-asc') return sorted.sort((a, b) => a.price - b.price);
  if (filters.sort === 'price-desc') return sorted.sort((a, b) => b.price - a.price);
  if (filters.sort === 'name-asc') return sorted.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return sortByBestSelling(sorted);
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
