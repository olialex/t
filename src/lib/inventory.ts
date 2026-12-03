/**
 * INVENTARIO PREVENTIVO (lógica pura, con tests en tests/inventory.test.ts)
 *
 *  1. Clasificación ABC por ingresos de la ventana (A = el 80 % de las ventas, B = hasta el 95 %, C = el resto y lo que no vende).
 *  2. Por producto: venta diaria (VDP), stock disponible (físico − pedidos abiertos), cobertura en días,
 *     lead time, stock de seguridad y punto de reorden (ROP = VDP × LT + SS).
 *  3. Semáforo: 🟢 ok · 🟡 preventivo · 🔴 crítico (cobertura < lead time) · agotado.
 *  4. Conteo cíclico: cada día toca un grupo distinto de productos clase A (rotación determinista, sin repetir hasta dar la vuelta).
 *
 * Se calcula en el navegador con los pedidos que el panel ya tiene (los últimos 500).
 */

export type AbcClass = 'A' | 'B' | 'C';
export type StockState = 'out' | 'critical' | 'prevent' | 'ok' | 'idle' | 'untracked';

export interface InventorySettings {
  /** Días de ventas que se miran para calcular la venta diaria. */
  windowDays: number;
  /** Días que tarda el proveedor (se puede ajustar por producto). */
  leadTime: number;
  /** Días extra de colchón según la clase. */
  safetyA: number;
  safetyB: number;
  safetyC: number;
}

export const DEFAULT_INVENTORY: InventorySettings = { windowDays: 30, leadTime: 7, safetyA: 5, safetyB: 3, safetyC: 2 };

const int = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
};

export function normalizeInventory(v?: Partial<InventorySettings> | null): InventorySettings {
  const d = DEFAULT_INVENTORY;
  return {
    windowDays: int(v?.windowDays, d.windowDays, 7, 180),
    leadTime: int(v?.leadTime, d.leadTime, 0, 120),
    safetyA: int(v?.safetyA, d.safetyA, 0, 60),
    safetyB: int(v?.safetyB, d.safetyB, 0, 60),
    safetyC: int(v?.safetyC, d.safetyC, 0, 60),
  };
}

/** Días extra que se piden comprar por encima del lead time + seguridad (cubrir hasta la próxima revisión). */
export const REVIEW_DAYS = 14;
/** Margen del semáforo amarillo: entre el lead time y (lead time + seguridad + 5 días). */
export const PREVENT_MARGIN_DAYS = 5;
export const CYCLE_COUNT_SIZE = 10;

export const REVIEW_EVERY: Record<AbcClass, string> = { A: 'a diario', B: '2 veces por semana', C: 'cada semana o dos' };

export interface InvProduct {
  id: string;
  name: string;
  sku?: string;
  stock: number | null;
  active: boolean;
  price: number;
  leadTime?: number;
  createdAt?: string;
}

export interface InvOrder {
  status: string;
  createdAt: string;
  items: { productId: string; quantity: number; price: number }[];
}

export interface InvRow {
  id: string;
  name: string;
  sku?: string;
  active: boolean;
  /** null = sin control de stock. */
  stock: number | null;
  abc: AbcClass;
  sold: number;
  revenue: number;
  /** Venta diaria promedio. */
  vdp: number;
  /** Unidades en pedidos que aún no se entregan (pendiente, confirmado, pagado). */
  committed: number;
  /** Físico − comprometido (puede ser negativo: se prometió más de lo que hay). */
  available: number | null;
  /** Días que alcanza lo disponible al ritmo actual (null si no hay ventas). */
  coverage: number | null;
  leadTime: number;
  safetyDays: number;
  /** Punto de reorden en unidades. */
  rop: number;
  state: StockState;
  /** Unidades sugeridas para comprar (0 si no hace falta). */
  suggested: number;
}

export interface InventoryReport {
  rows: InvRow[];
  windowDays: number;
  /** true si los pedidos cargados no alcanzan a cubrir toda la ventana (hay más de 500 y los más viejos quedaron fuera). */
  partial: boolean;
  counts: Record<StockState, number> & { A: number; B: number; C: number };
}

const DAY = 86_400_000;
const SOLD = new Set(['confirmed', 'paid', 'completed']);
const OPEN = new Set(['pending', 'confirmed', 'paid']);

const ORDER: Record<StockState, number> = { out: 0, critical: 1, prevent: 2, ok: 3, idle: 4, untracked: 5 };

export function buildInventory(
  products: InvProduct[],
  orders: InvOrder[],
  settingsIn: Partial<InventorySettings> | undefined,
  now: Date = new Date(),
  ordersLimit = 500,
): InventoryReport {
  const s = normalizeInventory(settingsIn);
  const since = now.getTime() - s.windowDays * DAY;

  const sold = new Map<string, number>();
  const revenue = new Map<string, number>();
  const committed = new Map<string, number>();
  let oldest = Infinity;
  for (const o of orders) {
    const at = Date.parse(o.createdAt);
    if (Number.isFinite(at) && at < oldest) oldest = at;
    const inWindow = Number.isFinite(at) && at >= since;
    for (const it of o.items) {
      const q = Math.max(0, Number(it.quantity) || 0);
      if (OPEN.has(o.status)) committed.set(it.productId, (committed.get(it.productId) ?? 0) + q);
      if (inWindow && SOLD.has(o.status)) {
        sold.set(it.productId, (sold.get(it.productId) ?? 0) + q);
        revenue.set(it.productId, (revenue.get(it.productId) ?? 0) + q * (Number(it.price) || 0));
      }
    }
  }

  // ABC por ingresos (Pareto): se mira el acumulado ANTES de sumar el producto, así el que cruza el 80 % sigue siendo A.
  const ranked = products.filter((p) => (revenue.get(p.id) ?? 0) > 0).sort((a, b) => (revenue.get(b.id)! - revenue.get(a.id)!) || a.name.localeCompare(b.name));
  const total = ranked.reduce((n, p) => n + revenue.get(p.id)!, 0);
  const abc = new Map<string, AbcClass>();
  let acc = 0;
  for (const p of ranked) {
    const before = total > 0 ? acc / total : 1;
    abc.set(p.id, before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C');
    acc += revenue.get(p.id)!;
  }

  const rows: InvRow[] = products.map((p) => {
    const cls = abc.get(p.id) ?? 'C';
    const units = sold.get(p.id) ?? 0;
    const createdAt = p.createdAt ? Date.parse(p.createdAt) : NaN;
    const from = Number.isFinite(createdAt) ? Math.max(createdAt, since) : since;
    const days = Math.min(s.windowDays, Math.max(1, Math.ceil((now.getTime() - from) / DAY)));
    const vdp = units / days;
    const com = committed.get(p.id) ?? 0;
    const tracked = p.stock !== null;
    const available = tracked ? p.stock! - com : null;
    const lt = p.leadTime !== undefined ? int(p.leadTime, s.leadTime, 0, 120) : s.leadTime;
    const ssDays = cls === 'A' ? s.safetyA : cls === 'B' ? s.safetyB : s.safetyC;
    const rop = Math.ceil(vdp * lt + vdp * ssDays);
    const coverage = vdp > 0 && available !== null ? Math.max(0, available) / vdp : null;

    let state: StockState;
    if (!tracked) state = 'untracked';
    else if (available! <= 0) state = 'out';
    else if (vdp === 0) state = 'idle';
    else if (coverage! < lt) state = 'critical';
    else if (coverage! <= lt + ssDays + PREVENT_MARGIN_DAYS) state = 'prevent';
    else state = 'ok';

    const needs = state === 'out' || state === 'critical' || state === 'prevent';
    const suggested = needs && vdp > 0 ? Math.max(0, Math.ceil(vdp * (lt + ssDays + REVIEW_DAYS) - Math.max(0, available!))) : 0;

    return {
      id: p.id, name: p.name, sku: p.sku, active: p.active, stock: p.stock, abc: cls, sold: units,
      revenue: revenue.get(p.id) ?? 0, vdp, committed: com, available, coverage, leadTime: lt, safetyDays: ssDays, rop, state, suggested,
    };
  });

  rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.coverage ?? Infinity) - (b.coverage ?? Infinity) || a.name.localeCompare(b.name));

  const counts = { out: 0, critical: 0, prevent: 0, ok: 0, idle: 0, untracked: 0, A: 0, B: 0, C: 0 };
  for (const r of rows) { counts[r.state]++; counts[r.abc]++; }

  // Si llegaron 500 pedidos y el más viejo es posterior al inicio de la ventana, puede faltar historia.
  const partial = orders.length >= ordersLimit && oldest > since;
  return { rows, windowDays: s.windowDays, partial, counts };
}

/** Productos que toca contar hoy (conteo ciego): clase A con stock controlado, rotando para recorrerlos todos. */
export function cycleCountList(rows: InvRow[], now: Date = new Date(), size = CYCLE_COUNT_SIZE): InvRow[] {
  let pool = rows.filter((r) => r.stock !== null && r.abc === 'A');
  if (!pool.length) pool = rows.filter((r) => r.stock !== null);
  pool = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  if (!pool.length) return [];
  const take = Math.min(size, pool.length);
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY);
  const start = (day * take) % pool.length;
  return Array.from({ length: take }, (_, i) => pool[(start + i) % pool.length]!);
}

export const STATE_LABEL: Record<StockState, string> = {
  out: 'Agotado', critical: 'Crítico', prevent: 'Preventivo', ok: 'Óptimo', idle: 'Sin ventas', untracked: 'Sin control',
};

export const STATE_HELP: Record<StockState, string> = {
  out: 'No queda disponible (todo está comprometido en pedidos). Reponer ya.',
  critical: 'Alcanza menos días que lo que tarda el proveedor. Comprar urgente, buscar otro proveedor u ocultarlo.',
  prevent: 'Se acerca al punto de reorden. Preparar la compra y confirmar tiempos con el proveedor.',
  ok: 'Cobertura suficiente. Sin acción.',
  idle: 'Tiene stock pero no se vendió en el período.',
  untracked: 'No lleva control de stock (siempre disponible).',
};

/** Columnas del CSV de compra sugerida (se abre en Excel o Google Sheets). */
export function purchaseCsv(rows: InvRow[]): string {
  const cell = (v: string | number) => {
    const t = String(v);
    return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const head = ['SKU', 'Producto', 'Clase', 'Disponible', 'Venta diaria', 'Cobertura (días)', 'Lead time (días)', 'Punto de reorden', 'Sugerido comprar'];
  const lines = rows
    .filter((r) => r.suggested > 0)
    .map((r) => [r.sku ?? '', r.name, r.abc, r.available ?? '', r.vdp.toFixed(2), r.coverage === null ? '' : r.coverage.toFixed(1), r.leadTime, r.rop, r.suggested].map(cell).join(','));
  return '﻿' + [head.join(','), ...lines].join('\n');
}
