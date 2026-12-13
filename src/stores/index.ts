import { derived, writable } from 'svelte/store';
import type { CartItem, Filters, Product, Selections } from '../types.ts';
import { addItem, cartMetrics, changeQuantity, removeItem, sanitizeCart } from '../lib/cart.ts';
import { DEFAULT_FILTERS } from '../lib/filters.ts';

/**
 * ESTADO COMPARTIDO ENTRE ISLAS.
 * Cada isla de Svelte es independiente, pero los módulos se comparten en el navegador,
 * así que estos stores sirven para que el botón del carrito, el drawer y las cards "hablen".
 */

// ---------- Paneles (solo uno abierto a la vez) ----------

export type Panel = 'cart' | 'filters' | 'search' | 'product' | null;

export const panel = writable<Panel>(null);
export const modalProduct = writable<Product | null>(null);

export function openPanel(next: Exclude<Panel, null>) {
  panel.set(next);
}
export function closePanel() {
  panel.set(null);
}
export function openProduct(product: Product) {
  modalProduct.set(product);
  panel.set('product');
}

// ---------- Toast ----------

export interface ToastData {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}
export const toast = writable<ToastData | null>(null);
let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, action?: { label: string; run: () => void }) {
  toastId += 1;
  toast.set({ id: toastId, message, actionLabel: action?.label, onAction: action?.run });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(null), 4000);
}

// ---------- Carrito (se guarda en localStorage) ----------

const CART_KEY = 'tienda_cart_v1';
/** Lo que la persona eligió en la ficha del producto (para que «Añadir combo» use la misma talla/color/cantidad). */
export const pdpPick = writable<{ selections: Selections; quantity: number }>({ selections: {}, quantity: 1 });

export const cart = writable<CartItem[]>([]);
export const cartReady = writable(false);

let cartStoreSlug = '';

/** Llamar UNA vez en el navegador (onMount). Lee el carrito guardado. */
export function loadCart(storeSlug: string) {
  try {
    const raw = localStorage.getItem(`${CART_KEY}:${storeSlug}`);
    cart.set(raw ? sanitizeCart(JSON.parse(raw)) : []);
  } catch {
    cart.set([]);
  }
  cartStoreSlug = storeSlug;
  cartReady.set(true);
}

cart.subscribe((items) => {
  if (!cartStoreSlug) return;
  try {
    localStorage.setItem(`${CART_KEY}:${cartStoreSlug}`, JSON.stringify(items));
  } catch {
    /* ver arriba */
  }
});

export function addToCart(product: Product, selections: Selections = {}, quantity = 1) {
  cart.update((items) => addItem(items, product, selections, quantity));
}
export function changeQty(key: string, delta: number) {
  cart.update((items) => changeQuantity(items, key, delta));
}
export function removeFromCart(key: string) {
  cart.update((items) => removeItem(items, key));
}
export function clearCart() {
  cart.set([]);
}

export const cartCount = derived(cart, (items) => cartMetrics(items).itemCount);

// ---------- Filtros del catálogo ----------

export const filters = writable<Filters>({ ...DEFAULT_FILTERS });
/** El catálogo avisa cuando ya está listo para recibir cambios (hidratado). */
export const catalogReady = writable(false);
