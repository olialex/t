import { deepClone } from '../lib/clone.ts';
import type { AdminProduct, Order, OrderStatus, ProductDraft, ProductPatch } from './types.ts';
import type { StoreConfig } from '../types.ts';
import type { QueuedAction } from '../lib/sync/outbox.ts';

/**
 * CAMBIOS DEL PANEL DE TIENDA (lo que se guarda en la cola) y cómo se VEN mientras esperan.
 *
 * Pantalla = datos del servidor ("base") + cambios pendientes ("overlay").
 * Estas funciones son puras: mismos datos de entrada -> misma lista de salida (por eso no hay parpadeos
 * ni saltos: nunca se usa la hora actual ni nada aleatorio aquí dentro).
 */

export const keyOf = {
  product: (id: string) => `product:${id}`,
  order: (id: string) => `order:${id}`,
  config: () => 'config',
};

/** Importación masiva (CSV): productos completos con id y enlace ya decididos. */
export interface ImportPayload {
  items: AdminProduct[];
}

export interface SavePayload {
  /** Producto completo tal como lo dejó el editor. Siempre trae id y slug (los calcula el cliente). */
  draft: ProductDraft & { id: string; slug: string };
  create: boolean;
  /** Posición al crear (la calcula el cliente al encolar para que no cambie). */
  position?: number;
}

/** undefined en el patch = "quitar este valor" (por ejemplo, el precio anterior). */
export function applyPatch<T extends object>(item: T, patch: Partial<T>): T {
  const next: Record<string, unknown> = { ...item, ...patch };
  for (const k of Object.keys(patch)) if ((patch as Record<string, unknown>)[k] === undefined) delete next[k];
  return next as T;
}

const iso = (ms: number) => new Date(ms).toISOString();

function rowFromDraft(draft: SavePayload['draft'], at: number, position: number): AdminProduct {
  const { id, slug, ...rest } = draft;
  const row = {
    ...(deepClone(rest) as Omit<ProductDraft, 'id' | 'slug'>),
    id,
    slug,
    previousSlugs: [],
    position,
    updatedAt: iso(at),
    createdAt: iso(at),
  } as AdminProduct;
  if (!row.compareAtPrice || row.compareAtPrice <= row.price) delete row.offerEndsAt;
  if (!row.offerEndsAt) delete row.offerEndsAt;
  return row;
}

/** Productos como se ven: servidor + cambios pendientes, aplicados en el orden en que se hicieron. */
export function overlayProducts(base: AdminProduct[], pending: QueuedAction[]): AdminProduct[] {
  let list = base;
  for (const a of pending) {
    if (a.kind === 'product.patch') {
      const { id, patch } = a.payload as { id: string; patch: ProductPatch };
      if (list.some((p) => p.id === id)) {
        list = list.map((p) => (p.id === id ? { ...applyPatch(p, patch as Partial<AdminProduct>), updatedAt: iso(a.at) } : p));
      }
    } else if (a.kind === 'product.save') {
      const { draft, create, position } = a.payload as SavePayload;
      const i = list.findIndex((p) => p.id === draft.id);
      if (i === -1) {
        if (create) list = [...list, rowFromDraft(draft, a.at, position ?? list.length + 1)];
      } else {
        const cur = list[i]!;
        const { id: _id, slug, ...fields } = deepClone(draft);
        void _id;
        const next = applyPatch(cur, { ...fields, updatedAt: iso(a.at) } as Partial<AdminProduct>);
        // Si cambió el enlace, el anterior pasa a previousSlugs (la tienda lo redirige con 301), igual que en el servidor.
        if (slug && slug !== cur.slug) {
          next.slug = slug;
          next.previousSlugs = [...new Set([...(cur.previousSlugs ?? []), cur.slug])].filter((s) => s !== slug);
        }
        // Un campo opcional vacío del editor ('' o undefined) no debe quedar como texto vacío.
        for (const k of ['subtitle', 'description', 'sku', 'badge', 'offerEndsAt'] as const) if (!next[k]) delete next[k];
        if (!next.compareAtPrice || next.compareAtPrice <= next.price) delete next.offerEndsAt;
        list = list.map((p, idx) => (idx === i ? next : p));
      }
    } else if (a.kind === 'product.delete') {
      const { id } = a.payload as { id: string };
      list = list.filter((p) => p.id !== id);
    } else if (a.kind === 'product.import') {
      const { items } = a.payload as ImportPayload;
      const byId = new Map(items.map((p) => [p.id, p]));
      const seen = new Set<string>();
      list = list.map((p) => {
        const n = byId.get(p.id);
        if (!n) return p;
        seen.add(p.id);
        return { ...n, updatedAt: iso(a.at) };
      });
      const fresh = items.filter((p) => !seen.has(p.id)).map((p) => ({ ...p, createdAt: iso(a.at), updatedAt: iso(a.at) }));
      if (fresh.length) list = [...list, ...fresh];
    }
  }
  return list;
}

export function overlayOrders(base: Order[], pending: QueuedAction[]): Order[] {
  let list = base;
  for (const a of pending) {
    if (a.kind !== 'order.status') continue;
    const { id, status } = a.payload as { id: string; status: OrderStatus };
    if (list.some((o) => o.id === id)) list = list.map((o) => (o.id === id ? { ...o, status } : o));
  }
  return list;
}

export function overlayConfig(base: StoreConfig | null, pending: QueuedAction[]): StoreConfig | null {
  let cfg = base;
  for (const a of pending) if (a.kind === 'config.save') cfg = a.payload as StoreConfig;
  return cfg;
}

/**
 * Cómo se funden dos cambios seguidos sobre lo mismo (ver Outbox.merge).
 * Ejemplo: tres cambios de stock del mismo producto = una sola petición con el último valor.
 */
export function mergePanel(prev: QueuedAction, next: QueuedAction): QueuedAction | null | undefined {
  if (prev.key !== next.key) return undefined;

  if (next.kind === 'product.delete') {
    // Crear y borrar antes de enviar = no hacer nada.
    if (prev.kind === 'product.save' && (prev.payload as SavePayload).create) return null;
    return next; // editar y luego borrar = solo borrar
  }
  if (prev.kind === 'product.delete') return undefined;

  if (next.kind === 'product.patch') {
    const n = next.payload as { id: string; patch: ProductPatch };
    if (prev.kind === 'product.patch') {
      const p = prev.payload as { id: string; patch: ProductPatch };
      return { ...prev, payload: { id: p.id, patch: { ...p.patch, ...n.patch } } };
    }
    if (prev.kind === 'product.save') {
      const p = prev.payload as SavePayload;
      return { ...prev, payload: { ...p, draft: applyPatch(p.draft, n.patch as Partial<SavePayload['draft']>) } };
    }
  }
  if (next.kind === 'product.save') {
    const n = next.payload as SavePayload;
    if (prev.kind === 'product.patch') return next;
    if (prev.kind === 'product.save') {
      const p = prev.payload as SavePayload;
      return { ...next, payload: { ...n, create: p.create, position: p.position ?? n.position } };
    }
  }
  if (next.kind === 'order.status' && prev.kind === 'order.status') return { ...prev, payload: next.payload };
  if (next.kind === 'config.save' && prev.kind === 'config.save') return { ...prev, payload: next.payload };
  return undefined;
}
