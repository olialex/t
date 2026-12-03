import type { ChangeEvent } from '../../admin/types.ts';

/**
 * CAMBIOS QUE LLEGAN DEL SERVIDOR (tiempo real) Y SE RETIENEN
 * La pantalla no reacciona sola a lo que hacen otras personas o dispositivos: esos cambios se guardan
 * aquí y se aplican cuando el usuario hace su siguiente acción (o pulsa "Actualizar").
 * Así nada se mueve mientras la persona está mirando o editando.
 */

export type Held<P extends { id: string; updatedAt?: string }, O extends { id: string }, C> =
  | { t: 'product'; e: ChangeEvent<P> }
  | { t: 'order'; e: ChangeEvent<O> }
  | { t: 'config'; c: C };

/** JSON con las claves ordenadas: dos objetos iguales dan el mismo texto aunque Postgres reordene las claves. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

export interface BaseData<P extends { id: string; updatedAt?: string }, O extends { id: string }, C> {
  products: P[];
  orders: O[];
  config: C | null;
}

/**
 * ¿Este aviso ya está reflejado en lo que la pantalla sabe? Pasa sobre todo con el "eco" de los
 * cambios propios: el servidor avisa de lo que acabamos de guardar nosotros. Se descarta para no
 * mostrar un "hay novedades" falso.
 */
export function isRedundant<P extends { id: string; updatedAt?: string }, O extends { id: string }, C>(
  h: Held<P, O, C>,
  base: BaseData<P, O, C>,
): boolean {
  if (h.t === 'config') return base.config !== null && stableJson(h.c) === stableJson(base.config);
  if (h.t === 'product') {
    const e = h.e;
    if (e.type === 'delete') return !base.products.some((p) => p.id === e.id);
    const cur = base.products.find((p) => p.id === e.row.id);
    if (!cur) return false;
    if (cur.updatedAt && e.row.updatedAt) return cur.updatedAt >= e.row.updatedAt;
    return stableJson(cur) === stableJson(e.row);
  }
  const e = h.e;
  if (e.type === 'delete') return !base.orders.some((o) => o.id === e.id);
  const cur = base.orders.find((o) => o.id === e.row.id);
  return !!cur && stableJson(cur) === stableJson(e.row);
}
