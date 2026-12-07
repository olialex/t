/**
 * COMBOS («Completa tu compra») — piezas puras, con tests.
 *
 * Cómo se eligen los productos que acompañan a otro:
 *  1) MANUAL: la tienda marca en el producto «Se vende bien con…» (ej. teléfono → funda, protector). Manda siempre.
 *  2) AUTOMÁTICO (solo si no hay manuales): productos de la misma categoría, con stock, los más vendidos primero.
 */
import type { Category, Product } from '../types.ts';
import { relatedProducts } from './seo.ts';

export const MAX_RELATED = 4;
const AUTO_LIMIT = 2;

/** Ids válidos para guardar: texto, sin repetir, sin el propio producto, máximo MAX_RELATED. */
export function cleanRelated(input: unknown, selfId = ''): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const v of input) {
    if (typeof v !== 'string') continue;
    const id = v.trim();
    if (!id || id === selfId || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_RELATED) break;
  }
  return out;
}

export interface Combo { items: Product[]; auto: boolean }

/** Productos que se ofrecen junto a `product`. Vacío si no hay nada que ofrecer. Solo productos con stock. */
export function comboFor(products: Product[], product: Product, categories: Category[]): Combo {
  const byId = new Map(products.map((p) => [p.id, p]));
  const manual = cleanRelated(product.related, product.id)
    .map((id) => byId.get(id))
    .filter((p): p is Product => !!p && p.inStock);
  if (manual.length) return { items: manual, auto: false };
  const auto = relatedProducts(products, product, categories, 50)
    .filter((p) => p.inStock)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (b.p.soldCount ?? 0) - (a.p.soldCount ?? 0) || a.i - b.i)
    .slice(0, AUTO_LIMIT)
    .map((x) => x.p);
  return { items: auto, auto: true };
}

/** Suma de precios en centavos exactos (evita 0.1 + 0.2). */
export function comboTotal(items: Pick<Product, 'price'>[]): number {
  return items.reduce((s, p) => s + Math.round(p.price * 100), 0) / 100;
}
