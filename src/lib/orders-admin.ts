import type { Order, OrderStatus } from '../admin/types.ts';
import { normalizeText } from './filters.ts';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  paid: 'Pagado',
  completed: 'Completado',
  cancelled: 'Cancelado',
};

/** A qué estados se puede pasar desde cada uno. Son las mismas reglas que impone tu base de datos (orders_guard_update). */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['paid', 'cancelled'],
  paid: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

/** Pedidos que todavía requieren atención. */
export const isOpen = (s: OrderStatus) => s === 'pending' || s === 'confirmed' || s === 'paid';

export function canMove(from: OrderStatus, to: OrderStatus): boolean {
  return NEXT_STATUSES[from].includes(to);
}

export function orderTotal(items: Order['items']): number {
  return Math.round(items.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100;
}

export function itemCount(order: Order): number {
  return order.items.reduce((s, i) => s + i.quantity, 0);
}

export type OrderFilter = OrderStatus | 'all' | 'open';

/** "open" = lo que requiere atención (pendiente, confirmado o pagado sin entregar). */
export function filterOrders(orders: Order[], filter: OrderFilter, query: string): Order[] {
  const q = normalizeText(query).replace(/^#/, '');
  return orders
    .filter((o) => {
      if (filter === 'open') return isOpen(o.status);
      return filter === 'all' || o.status === filter;
    })
    .filter((o) => !q || normalizeText(`${o.code} ${o.customer}`).includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function countByStatus(orders: Order[]): Record<OrderStatus | 'all' | 'open', number> {
  const c = { all: orders.length, open: 0, pending: 0, confirmed: 0, paid: 0, completed: 0, cancelled: 0 };
  for (const o of orders) {
    c[o.status] += 1;
    if (isOpen(o.status)) c.open += 1;
  }
  return c;
}
