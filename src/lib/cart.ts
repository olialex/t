import type { CartItem, Product, Selections } from '../types.ts';

export const MAX_QTY_PER_ITEM = 99;

/** Misma clave = mismo renglón del carrito. Camiseta M ≠ camiseta L. */
export function cartKey(productId: string, selections: Selections = {}): string {
  const parts = Object.keys(selections)
    .sort()
    .map((name) => `${name}=${selections[name]}`);
  return parts.length ? `${productId}::${parts.join('|')}` : productId;
}

export function addItem(
  items: CartItem[],
  product: Product,
  selections: Selections = {},
  quantity = 1,
): CartItem[] {
  if (!product.inStock || quantity < 1) return items;
  const key = cartKey(product.id, selections);
  const existing = items.find((i) => i.key === key);

  if (existing) {
    return items.map((i) =>
      i.key === key ? { ...i, quantity: Math.min(MAX_QTY_PER_ITEM, i.quantity + quantity) } : i,
    );
  }
  return [
    ...items,
    {
      key,
      productId: product.id,
      name: product.name,
      price: product.price,
      image: product.image,
      selections: { ...selections },
      quantity: Math.min(MAX_QTY_PER_ITEM, quantity),
    },
  ];
}

/** Suma o resta cantidad. Si llega a 0 el producto sale del carrito. */
export function changeQuantity(items: CartItem[], key: string, delta: number): CartItem[] {
  return items
    .map((i) =>
      i.key === key
        ? { ...i, quantity: Math.max(0, Math.min(MAX_QTY_PER_ITEM, i.quantity + delta)) }
        : i,
    )
    .filter((i) => i.quantity > 0);
}

export function removeItem(items: CartItem[], key: string): CartItem[] {
  return items.filter((i) => i.key !== key);
}

export interface CartMetrics {
  itemCount: number;
  subtotal: number;
  /** null si la tienda no usa envío gratis. */
  freeShipping: null | { reached: boolean; remaining: number; percent: number };
}

export function cartMetrics(items: CartItem[], freeShippingFrom?: number): CartMetrics {
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  // Se redondea a centavos para evitar 0.1 + 0.2 = 0.30000000000000004
  const subtotal = Math.round(items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

  let freeShipping: CartMetrics['freeShipping'] = null;
  if (freeShippingFrom && freeShippingFrom > 0) {
    freeShipping = {
      reached: subtotal >= freeShippingFrom,
      remaining: Math.max(0, Math.round((freeShippingFrom - subtotal) * 100) / 100),
      percent: Math.min(100, Math.round((subtotal / freeShippingFrom) * 100)),
    };
  }
  return { itemCount, subtotal, freeShipping };
}

/**
 * El carrito se guarda en localStorage; cualquiera puede editarlo.
 * Esta función descarta lo que no tenga la forma correcta antes de usarlo.
 */
export function sanitizeCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const clean: CartItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const image = e.image as Record<string, unknown> | undefined;
    if (
      typeof e.key !== 'string' ||
      typeof e.productId !== 'string' ||
      typeof e.name !== 'string' ||
      typeof e.price !== 'number' ||
      !Number.isFinite(e.price) ||
      e.price < 0 ||
      typeof e.quantity !== 'number' ||
      !Number.isInteger(e.quantity) ||
      e.quantity < 1
    ) {
      continue;
    }
    const selections: Selections = {};
    if (e.selections && typeof e.selections === 'object') {
      for (const [k, v] of Object.entries(e.selections as Record<string, unknown>)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (typeof v === 'string') selections[k] = v;
      }
    }
    clean.push({
      key: e.key,
      productId: e.productId,
      name: e.name,
      price: e.price,
      image: {
        src: typeof image?.src === 'string' ? image.src : '',
        alt: typeof image?.alt === 'string' ? image.alt : e.name,
      },
      selections,
      quantity: Math.min(MAX_QTY_PER_ITEM, e.quantity),
    });
  }
  return clean;
}

/** Texto corto de las características elegidas: "Talla: M · Color: Negro". */
export function describeSelections(selections: Selections): string {
  return Object.entries(selections)
    .map(([name, value]) => `${name}: ${value}`)
    .join(' · ');
}
