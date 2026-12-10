import type { CollectionMerchandisingRule, MerchandisingConfig, Product, ShelfStrategy } from '../types.ts';
import { soldCountOf } from './best-sellers.ts';

const DAY_MS = 86_400_000;

export const DEFAULT_NEW_PRODUCT_DAYS = 30;
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;
export const DEFAULT_BEST_SELLER_MIN_UNITS = 25;

export const MERCHANDISING_STRATEGIES: { id: ShelfStrategy; label: string; description: string }[] = [
  {
    id: 'balanced',
    label: 'Estante equilibrado (recomendado)',
    description: 'Combina novedades recientes, productos más vendidos y ofertas activas para que nada quede escondido.',
  },
  {
    id: 'best-sellers',
    label: 'Más vendidos primero',
    description: 'Prioriza los artículos con más unidades vendidas en pedidos confirmados.',
  },
  {
    id: 'low-stock-first',
    label: 'Más vendidos con poco stock',
    description: 'Empuja al frente los productos populares con pocas unidades disponibles para liquidar últimas piezas.',
  },
  {
    id: 'new-first',
    label: 'Lo más nuevo primero',
    description: 'Muestra los ingresos recientes arriba del todo según su fecha de creación.',
  },
  {
    id: 'offers-first',
    label: 'Ofertas primero',
    description: 'Coloca primero los productos con descuento vigente, ordenados por mayor porcentaje de ahorro.',
  },
  {
    id: 'manual',
    label: 'Orden manual',
    description: 'Respeta el orden exacto elegido en la colección o catálogo del comercio.',
  },
  {
    id: 'price-asc',
    label: 'Precio: menor a mayor',
    description: 'Ordena desde el artículo más económico al de mayor valor.',
  },
  {
    id: 'price-desc',
    label: 'Precio: mayor a menor',
    description: 'Ordena desde el artículo de mayor valor al más económico.',
  },
];

const STRATEGY_IDS = new Set<string>(MERCHANDISING_STRATEGIES.map((s) => s.id));

export const DEFAULT_MERCHANDISING: MerchandisingConfig = {
  defaultStrategy: 'balanced',
  outOfStockToEnd: true,
  lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
  showNewBadge: true,
  newDays: DEFAULT_NEW_PRODUCT_DAYS,
  showOfferBadge: true,
  showBestSellerBadge: true,
  bestSellerMinUnits: DEFAULT_BEST_SELLER_MIN_UNITS,
  pinnedProductIds: [],
  demotedProductIds: [],
  collectionRules: {},
};

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function cleanIdList(raw: unknown, exclude?: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || seen.has(id) || exclude?.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function normalizeCollectionRule(raw: unknown): CollectionMerchandisingRule {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const strategy =
    r.strategy === 'inherit' || (typeof r.strategy === 'string' && STRATEGY_IDS.has(r.strategy))
      ? (r.strategy as ShelfStrategy | 'inherit')
      : undefined;
  const pinnedProductIds = cleanIdList(r.pinnedProductIds);
  const pinnedSet = new Set(pinnedProductIds);
  const demotedProductIds = cleanIdList(r.demotedProductIds, pinnedSet);
  const orderedProductIds = cleanIdList(r.orderedProductIds);
  const out: CollectionMerchandisingRule = {};
  if (strategy && strategy !== 'inherit') out.strategy = strategy;
  if (typeof r.outOfStockToEnd === 'boolean') out.outOfStockToEnd = r.outOfStockToEnd;
  if (pinnedProductIds.length > 0) out.pinnedProductIds = pinnedProductIds;
  if (demotedProductIds.length > 0) out.demotedProductIds = demotedProductIds;
  if (orderedProductIds.length > 0) out.orderedProductIds = orderedProductIds;
  return out;
}

export function normalizeMerchandising(raw?: Partial<MerchandisingConfig> | null): MerchandisingConfig {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pinnedProductIds = cleanIdList(r.pinnedProductIds);
  const demotedProductIds = cleanIdList(r.demotedProductIds, new Set(pinnedProductIds));

  const collectionRules: Record<string, CollectionMerchandisingRule> = {};
  if (r.collectionRules && typeof r.collectionRules === 'object' && !Array.isArray(r.collectionRules)) {
    for (const [colId, rule] of Object.entries(r.collectionRules)) {
      if (!colId.trim()) continue;
      const clean = normalizeCollectionRule(rule);
      if (Object.keys(clean).length > 0) {
        collectionRules[colId] = clean;
      }
    }
  }

  return {
    defaultStrategy:
      typeof r.defaultStrategy === 'string' && STRATEGY_IDS.has(r.defaultStrategy)
        ? (r.defaultStrategy as ShelfStrategy)
        : DEFAULT_MERCHANDISING.defaultStrategy,
    outOfStockToEnd:
      typeof r.outOfStockToEnd === 'boolean' ? r.outOfStockToEnd : DEFAULT_MERCHANDISING.outOfStockToEnd,
    lowStockThreshold: clampInt(r.lowStockThreshold, DEFAULT_MERCHANDISING.lowStockThreshold, 1, 200),
    showNewBadge: typeof r.showNewBadge === 'boolean' ? r.showNewBadge : DEFAULT_MERCHANDISING.showNewBadge,
    newDays: clampInt(r.newDays, DEFAULT_MERCHANDISING.newDays, 1, 365),
    showOfferBadge: typeof r.showOfferBadge === 'boolean' ? r.showOfferBadge : DEFAULT_MERCHANDISING.showOfferBadge,
    showBestSellerBadge:
      typeof r.showBestSellerBadge === 'boolean' ? r.showBestSellerBadge : DEFAULT_MERCHANDISING.showBestSellerBadge,
    bestSellerMinUnits: clampInt(r.bestSellerMinUnits, DEFAULT_MERCHANDISING.bestSellerMinUnits, 1, 10000),
    pinnedProductIds,
    demotedProductIds,
    collectionRules,
  };
}

function offerActive(p: Pick<Product, 'price' | 'compareAtPrice' | 'offerEndsAt'>, now: number): boolean {
  if (typeof p.compareAtPrice !== 'number' || p.compareAtPrice <= p.price) return false;
  if (!p.offerEndsAt) return true;
  const ends = Date.parse(p.offerEndsAt);
  return !Number.isFinite(ends) || ends > now;
}

function discountRatio(p: Pick<Product, 'price' | 'compareAtPrice' | 'offerEndsAt'>, now: number): number {
  if (!offerActive(p, now) || !p.compareAtPrice || p.compareAtPrice <= 0) return 0;
  return (p.compareAtPrice - p.price) / p.compareAtPrice;
}

export function isLowStockProduct(
  product: Pick<Product, 'inStock' | 'stock'>,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
): boolean {
  if (!product.inStock) return false;
  if (typeof product.stock !== 'number' || !Number.isFinite(product.stock)) return false;
  return product.stock > 0 && product.stock <= threshold;
}

function ageDaysOf(product: Pick<Product, 'createdAt'>, now: number): number | null {
  if (!product.createdAt) return null;
  const created = Date.parse(product.createdAt);
  if (!Number.isFinite(created)) return null;
  return Math.max(0, (now - created) / DAY_MS);
}

function balancedScore(
  product: Pick<Product, 'createdAt' | 'soldCount' | 'price' | 'compareAtPrice' | 'offerEndsAt' | 'inStock' | 'stock'>,
  opts: { now: number; newDays: number; lowStockThreshold: number },
): number {
  const ageDays = ageDaysOf(product, opts.now);
  const recencyScore =
    ageDays !== null && ageDays <= opts.newDays
      ? 55 * (1 - ageDays / (opts.newDays + 1)) + 12
      : 0;
  const salesScore = Math.min(48, Math.log1p(soldCountOf(product)) * 10);
  const offerScore = offerActive(product, opts.now) ? 18 : 0;
  const lowStockScore = isLowStockProduct(product, opts.lowStockThreshold) ? 6 : 0;
  return recencyScore + salesScore + offerScore + lowStockScore;
}

export interface SortShelfOptions {
  merchandising?: Partial<MerchandisingConfig> | null;
  strategy?: ShelfStrategy;
  outOfStockToEnd?: boolean;
  lowStockThreshold?: number;
  newDays?: number;
  pinnedProductIds?: readonly string[];
  demotedProductIds?: readonly string[];
  now?: number;
}

/**
 * Orden determinista del estante con reglas configurables:
 *   - Tier 0: Productos fijados al frente (orden elegido por el comercio)
 *   - Tier 1: Productos normales ordenados por la estrategia activa
 *   - Tier 2: Productos enviados al final (por estrategia o orden de degradación)
 *   - Tier 3: Productos agotados (si `outOfStockToEnd` está activo)
 */
export function sortProductsByStrategyStable<
  T extends Pick<Product, 'id' | 'name' | 'price' | 'compareAtPrice' | 'offerEndsAt' | 'createdAt' | 'soldCount' | 'inStock' | 'stock'>,
>(products: readonly T[], opts: SortShelfOptions = {}): T[] {
  const cfg = normalizeMerchandising(opts.merchandising);
  const strategy = opts.strategy ?? cfg.defaultStrategy;
  const outOfStockToEnd = opts.outOfStockToEnd ?? cfg.outOfStockToEnd;
  const lowStockThreshold = clampInt(opts.lowStockThreshold, cfg.lowStockThreshold, 1, 200);
  const newDays = clampInt(opts.newDays, cfg.newDays, 1, 365);
  const now = opts.now ?? Date.now();

  const pinnedList = opts.pinnedProductIds ?? cfg.pinnedProductIds;
  const demotedList = opts.demotedProductIds ?? cfg.demotedProductIds;
  const pinnedIndex = new Map<string, number>();
  pinnedList.forEach((id, i) => {
    if (!pinnedIndex.has(id)) pinnedIndex.set(id, i);
  });
  const demotedIndex = new Map<string, number>();
  demotedList.forEach((id, i) => {
    if (!pinnedIndex.has(id) && !demotedIndex.has(id)) demotedIndex.set(id, i);
  });

  const tierOf = (p: T): number => {
    if (outOfStockToEnd && !p.inStock) return 3;
    if (pinnedIndex.has(p.id)) return 0;
    if (demotedIndex.has(p.id)) return 2;
    return 1;
  };

  const compareByStrategy = (a: T, b: T, aIdx: number, bIdx: number): number => {
    switch (strategy) {
      case 'manual':
        return aIdx - bIdx;
      case 'price-asc':
        return a.price - b.price || aIdx - bIdx;
      case 'price-desc':
        return b.price - a.price || aIdx - bIdx;
      case 'new-first': {
        const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
        const safeA = Number.isFinite(aTime) ? aTime : 0;
        const safeB = Number.isFinite(bTime) ? bTime : 0;
        return safeB - safeA || soldCountOf(b) - soldCountOf(a) || aIdx - bIdx;
      }
      case 'offers-first': {
        const aSale = offerActive(a, now) ? 1 : 0;
        const bSale = offerActive(b, now) ? 1 : 0;
        if (bSale !== aSale) return bSale - aSale;
        const discDiff = discountRatio(b, now) - discountRatio(a, now);
        if (Math.abs(discDiff) > 1e-6) return discDiff;
        return soldCountOf(b) - soldCountOf(a) || aIdx - bIdx;
      }
      case 'low-stock-first': {
        const aLow = isLowStockProduct(a, lowStockThreshold) ? 1 : 0;
        const bLow = isLowStockProduct(b, lowStockThreshold) ? 1 : 0;
        if (bLow !== aLow) return bLow - aLow;
        if (aLow === 1 && bLow === 1) {
          const soldDiff = soldCountOf(b) - soldCountOf(a);
          if (soldDiff !== 0) return soldDiff;
          return (a.stock ?? Infinity) - (b.stock ?? Infinity) || aIdx - bIdx;
        }
        return soldCountOf(b) - soldCountOf(a) || aIdx - bIdx;
      }
      case 'best-sellers':
        return soldCountOf(b) - soldCountOf(a) || aIdx - bIdx;
      case 'balanced':
      default: {
        const diff =
          balancedScore(b, { now, newDays, lowStockThreshold }) -
          balancedScore(a, { now, newDays, lowStockThreshold });
        if (Math.abs(diff) > 1e-6) return diff;
        return soldCountOf(b) - soldCountOf(a) || aIdx - bIdx;
      }
    }
  };

  return products
    .map((product, index) => ({ product, index, tier: tierOf(product) }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier === 0) {
        return (pinnedIndex.get(a.product.id) ?? 0) - (pinnedIndex.get(b.product.id) ?? 0);
      }
      if (a.tier === 2) {
        return (demotedIndex.get(a.product.id) ?? 0) - (demotedIndex.get(b.product.id) ?? 0);
      }
      return compareByStrategy(a.product, b.product, a.index, b.index);
    })
    .map((entry) => entry.product);
}

export function resolveCollectionMerchandising(
  collectionId: string,
  inlineRule: CollectionMerchandisingRule | undefined,
  merchandising?: Partial<MerchandisingConfig> | null,
): {
  strategy: ShelfStrategy;
  outOfStockToEnd: boolean;
  lowStockThreshold: number;
  newDays: number;
  pinnedProductIds: string[];
  demotedProductIds: string[];
  orderedProductIds: string[];
} {
  const base = normalizeMerchandising(merchandising);
  const storedRule = base.collectionRules?.[collectionId];
  const rule = normalizeCollectionRule({ ...storedRule, ...inlineRule });

  const strategy =
    rule.strategy && rule.strategy !== 'inherit' ? rule.strategy : base.defaultStrategy;
  const outOfStockToEnd =
    rule.outOfStockToEnd !== undefined ? rule.outOfStockToEnd : base.outOfStockToEnd;

  return {
    strategy,
    outOfStockToEnd,
    lowStockThreshold: base.lowStockThreshold,
    newDays: base.newDays,
    pinnedProductIds: rule.pinnedProductIds ?? [],
    demotedProductIds: rule.demotedProductIds ?? [],
    orderedProductIds: rule.orderedProductIds ?? [],
  };
}

export function sortCollectionItems<
  T extends Pick<Product, 'id' | 'name' | 'price' | 'compareAtPrice' | 'offerEndsAt' | 'createdAt' | 'soldCount' | 'inStock' | 'stock'>,
>(
  collectionId: string,
  items: readonly T[],
  inlineRule: CollectionMerchandisingRule | undefined,
  merchandising?: Partial<MerchandisingConfig> | null,
  now: number = Date.now(),
): T[] {
  const resolved = resolveCollectionMerchandising(collectionId, inlineRule, merchandising);
  let orderedItems = items;
  if (resolved.strategy === 'manual' && resolved.orderedProductIds.length > 0) {
    const orderMap = new Map(resolved.orderedProductIds.map((id, i) => [id, i]));
    orderedItems = [...items]
      .map((item, idx) => ({ item, idx, pos: orderMap.get(item.id) }))
      .sort((a, b) => {
        if (a.pos !== undefined && b.pos !== undefined) return a.pos - b.pos;
        if (a.pos !== undefined) return -1;
        if (b.pos !== undefined) return 1;
        return a.idx - b.idx;
      })
      .map((entry) => entry.item);
  }
  return sortProductsByStrategyStable(orderedItems, {
    merchandising,
    strategy: resolved.strategy,
    outOfStockToEnd: resolved.outOfStockToEnd,
    lowStockThreshold: resolved.lowStockThreshold,
    newDays: resolved.newDays,
    pinnedProductIds: resolved.pinnedProductIds,
    demotedProductIds: resolved.demotedProductIds,
    now,
  });
}
