import type { Product } from '../types.ts';

/**
 * ORDEN POR MÁS VENDIDOS (lógica pura, probada en tests/best-sellers.test.ts)
 * Calcula unidades vendidas a partir de pedidos válidos (confirmados, pagados o completados)
 * y ordena productos de mayor a menor cantidad vendida, conservando el orden relativo ante empates.
 */

export interface OrderSalesRecord {
  status?: string | null;
  items?: readonly { productId?: string | null; quantity?: number | null }[] | null;
}

const SOLD_STATUSES = new Set(['confirmed', 'paid', 'completed']);

export function aggregateSoldCounts(orders: readonly OrderSalesRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const order of orders) {
    const status = String(order.status ?? '').trim().toLowerCase();
    if (!SOLD_STATUSES.has(status)) continue;
    for (const item of order.items ?? []) {
      const productId = typeof item.productId === 'string' ? item.productId : '';
      if (!productId) continue;
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      counts.set(productId, (counts.get(productId) ?? 0) + qty);
    }
  }
  return counts;
}

export function soldCountOf(product: Pick<Product, 'soldCount'>): number {
  const n = Number(product.soldCount);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function attachSoldCounts<T extends Product>(
  products: readonly T[],
  counts: ReadonlyMap<string, number>,
): T[] {
  return products.map((p) => ({
    ...p,
    soldCount: counts.get(p.id) ?? soldCountOf(p),
  }));
}

/** Ordena productos de más vendidos a menos vendidos, manteniendo el orden relativo en empates. */
export function sortByBestSelling<T extends Pick<Product, 'soldCount'>>(products: readonly T[]): T[] {
  return products
    .map((product, index) => ({ product, index, sold: soldCountOf(product) }))
    .sort((a, b) => (b.sold !== a.sold ? b.sold - a.sold : a.index - b.index))
    .map((entry) => entry.product);
}
