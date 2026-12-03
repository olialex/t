import { isOpen } from './orders-admin.ts';
import type { AdminProduct, Order } from '../admin/types.ts';
import { isLow, isOut } from './products-admin.ts';

export interface DayPoint {
  /** Fecha local AAAA-MM-DD */
  day: string;
  orders: number;
  revenue: number;
}

export interface DashboardMetrics {
  ordersToday: number;
  openOrders: number;
  /** Ventas = pedidos confirmados o completados. */
  revenueToday: number;
  revenue7d: number;
  averageTicket7d: number;
  days: DayPoint[];
  topProducts: { productId: string; name: string; units: number }[];
  lowStock: AdminProduct[];
  outOfStock: AdminProduct[];
  activeProducts: number;
}

/** Fecha local AAAA-MM-DD sin depender de la zona horaria del servidor. */
export function localDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const counts = (o: Order) => o.status === 'confirmed' || o.status === 'paid' || o.status === 'completed';
const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeDashboard(
  orders: Order[],
  products: AdminProduct[],
  now: Date = new Date(),
): DashboardMetrics {
  const days: DayPoint[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push({ day: localDay(d), orders: 0, revenue: 0 });
  }
  const byDay = new Map(days.map((d) => [d.day, d]));
  const units = new Map<string, { name: string; units: number }>();

  for (const o of orders) {
    const point = byDay.get(localDay(new Date(o.createdAt)));
    if (!point || o.status === 'cancelled') continue;
    point.orders += 1;
    if (counts(o)) {
      point.revenue = round2(point.revenue + o.total);
      for (const item of o.items) {
        const cur = units.get(item.productId) ?? { name: item.name, units: 0 };
        cur.units += item.quantity;
        units.set(item.productId, cur);
      }
    }
  }

  const today = days[days.length - 1]!;
  const revenue7d = round2(days.reduce((s, d) => s + d.revenue, 0));
  const salesCount = orders.filter((o) => counts(o) && byDay.has(localDay(new Date(o.createdAt)))).length;

  return {
    ordersToday: today.orders,
    openOrders: orders.filter((o) => isOpen(o.status)).length,
    revenueToday: today.revenue,
    revenue7d,
    averageTicket7d: salesCount ? round2(revenue7d / salesCount) : 0,
    days,
    topProducts: [...units.entries()]
      .map(([productId, v]) => ({ productId, ...v }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 5),
    lowStock: products.filter((p) => p.active && isLow(p)),
    outOfStock: products.filter((p) => p.active && isOut(p)),
    activeProducts: products.filter((p) => p.active).length,
  };
}
