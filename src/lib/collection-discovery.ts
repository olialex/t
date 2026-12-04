import type { Category, Product } from '../types.ts';
import { isOnSale } from './filters.ts';

export const DISCOVERY_BATCH_SIZE = 8;

/**
 * Construye una lista determinística de productos del catálogo para mostrar
 * en «Esto te puede interesar» al llegar al final de una colección.
 *
 * Prioridad:
 *  1. Productos disponibles (`inStock`) que comparten categoría (o categoría padre)
 *     con los productos de la colección actual.
 *  2. Productos disponibles en oferta.
 *  3. Resto de productos disponibles del catálogo.
 *  4. Productos agotados (al final), nunca duplicando productos ya vistos en la colección.
 */
export function buildRecommendedFeed(
  collectionItems: readonly Product[],
  allProducts: readonly Product[],
  categories: readonly Category[] = [],
): Product[] {
  const seen = new Set(collectionItems.map((p) => p.id));
  const candidates = allProducts.filter((p) => !seen.has(p.id));
  if (candidates.length === 0) return [];

  const parentById = new Map<string, string | null>(categories.map((c) => [c.id, c.parentId]));
  const directCategories = new Set(collectionItems.map((p) => p.categoryId).filter(Boolean));
  const familyCategories = new Set<string>();
  for (const catId of directCategories) {
    familyCategories.add(catId);
    const parent = parentById.get(catId);
    if (parent) familyCategories.add(parent);
  }

  const score = (p: Product): number => {
    let s = 0;
    if (p.inStock) s += 100;
    if (directCategories.has(p.categoryId)) {
      s += 40;
    } else {
      const parent = parentById.get(p.categoryId);
      if (familyCategories.has(p.categoryId) || (parent && familyCategories.has(parent))) s += 25;
    }
    if (isOnSale(p)) s += 10;
    return s;
  };

  return candidates
    .map((product, index) => ({ product, index, s: score(product) }))
    .sort((a, b) => (b.s !== a.s ? b.s - a.s : a.index - b.index))
    .map((entry) => entry.product);
}

/** Calcula la porción visible y cuántos productos quedan por cargar en el scroll infinito. */
export function sliceDiscoveryFeed<T>(items: readonly T[], visibleCount: number, batchSize = DISCOVERY_BATCH_SIZE) {
  const safeCount = Math.max(batchSize, Math.floor(visibleCount));
  const clamped = Math.min(items.length, safeCount);
  return {
    visible: items.slice(0, clamped),
    shown: clamped,
    total: items.length,
    remaining: Math.max(0, items.length - clamped),
    hasMore: clamped < items.length,
  };
}
