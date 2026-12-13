import type { Img, MerchandisingConfig, Product } from '../types.ts';
import { isOnSale } from './filters.ts';
import { soldCountOf } from './best-sellers.ts';
import {
  DEFAULT_BEST_SELLER_MIN_UNITS,
  DEFAULT_NEW_PRODUCT_DAYS,
  normalizeMerchandising,
} from './merchandising.ts';

const DAY_MS = 86_400_000;
export const NEW_PRODUCT_DAYS = DEFAULT_NEW_PRODUCT_DAYS;
export const BEST_SELLER_MIN_UNITS = DEFAULT_BEST_SELLER_MIN_UNITS;

export type ProductBadgeKind = 'out' | 'sale' | 'new' | 'popular';

export interface ProductBadge {
  kind: ProductBadgeKind;
  label: string;
}

export interface DescriptionContent {
  paragraphs: string[];
  highlights: string[];
}

/**
 * Devuelve la galería limpia (sin duplicados por `src` ni entradas vacías).
 * Si ninguna foto tiene `src`, devuelve lista vacía para mostrar un estado limpio.
 */
export function uniqueGallery(gallery: readonly Img[], fallback?: Img): Img[] {
  const seen = new Set<string>();
  const out: Img[] = [];
  // `fallback` (la miniatura de portada) SOLO se usa si la galería no tiene ninguna foto:
  // si no, la miniatura (otra URL de la misma foto) se contaba como una segunda foto.
  const hasGallery = gallery.some((g) => (g?.src ?? '').trim());
  for (const img of [...gallery, ...(!hasGallery && fallback ? [fallback] : [])]) {
    const src = (img?.src ?? '').trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push({ src, alt: img.alt ?? '', ...(img.thumb ? { thumb: img.thumb } : {}) });
  }
  return out;
}

/** Porcentaje entero de ahorro cuando hay oferta activa. */
export function discountPercent(
  product: Pick<Product, 'price' | 'compareAtPrice' | 'offerEndsAt'>,
  now: number = Date.now(),
): number | null {
  if (!isOnSale(product, now) || !product.compareAtPrice || product.compareAtPrice <= 0) return null;
  const pct = Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100);
  return pct >= 2 ? pct : null;
}

/** Determina por fecha de creación si el producto es reciente. */
export function isNewProduct(
  product: Pick<Product, 'createdAt'>,
  now: Date | number = Date.now(),
  maxDays = NEW_PRODUCT_DAYS,
): boolean {
  if (!product.createdAt) return false;
  const created = Date.parse(product.createdAt);
  if (!Number.isFinite(created)) return false;
  const t = typeof now === 'number' ? now : now.getTime();
  return created >= t - maxDays * DAY_MS && created <= t + DAY_MS;
}

export interface BadgeResolveOptions {
  now?: Date | number;
  merchandising?: Partial<MerchandisingConfig> | null;
  bestSellerMinUnits?: number;
}

/**
 * Etiqueta automática basada en estado real y configuración general (sin editar producto por producto):
 *   1. Agotado (`!inStock`)
 *   2. Oferta activa (`-{pct}%` o `Oferta`, si `showOfferBadge` está activo)
 *   3. Nuevo (`Nuevo` según `createdAt <= newDays` cuando `showNewBadge` está activo)
 *   4. Alta demanda (`Más vendido` según `soldCount >= bestSellerMinUnits` cuando `showBestSellerBadge` está activo)
 */
export function resolveProductBadge(
  product: Pick<Product, 'inStock' | 'price' | 'compareAtPrice' | 'offerEndsAt' | 'soldCount' | 'createdAt'>,
  nowOrOpts: Date | number | BadgeResolveOptions = Date.now(),
  bestSellerMinUnits?: number,
): ProductBadge | null {
  const opts: BadgeResolveOptions =
    typeof nowOrOpts === 'object' && !(nowOrOpts instanceof Date)
      ? nowOrOpts
      : { now: nowOrOpts, bestSellerMinUnits };

  const cfg = normalizeMerchandising(opts.merchandising);
  const minUnits = opts.bestSellerMinUnits ?? cfg.bestSellerMinUnits;
  const t = opts.now === undefined ? Date.now() : typeof opts.now === 'number' ? opts.now : opts.now.getTime();

  if (!product.inStock) return { kind: 'out', label: 'Agotado' };
  if (cfg.showOfferBadge && isOnSale(product, t)) {
    return { kind: 'sale', label: 'Oferta' };
  }
  if (cfg.showNewBadge && isNewProduct(product, t, cfg.newDays)) {
    return { kind: 'new', label: 'Nuevo' };
  }
  if (cfg.showBestSellerBadge && soldCountOf(product) >= minUnits) {
    return { kind: 'popular', label: 'Más vendido' };
  }
  return null;
}

/**
 * Resumen corto (máx. ~140 caracteres) para la vista rápida / preview:
 * muestra solo lo esencial para no abrumar; los detalles completos viven en la página del producto.
 */
export function previewSummary(description: string | undefined, subtitle: string | undefined, max = 140): string {
  const sub = (subtitle ?? '').trim();
  if (sub) return truncateWords(sub, max);
  const raw = (description ?? '').trim();
  if (!raw) return '';
  const firstBlock = raw
    .split(/\n+/)
    .map((line) => line.replace(/^[-•✔*]\s*/, '').trim())
    .find(Boolean);
  return firstBlock ? truncateWords(firstBlock, max) : '';
}

function truncateWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * Separa la descripción del producto en párrafos narrativos y puntos destacados
 * (líneas que empiezan con `-`, `•`, `✔` o `*`), para integrarlos visualmente sin muros de texto.
 */
export function parseDescriptionSections(description: string | undefined): DescriptionContent {
  const raw = (description ?? '').trim();
  if (!raw) return { paragraphs: [], highlights: [] };

  const paragraphs: string[] = [];
  const highlights: string[] = [];

  for (const block of raw.split(/\n{2,}/)) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const proseLines: string[] = [];
    for (const line of lines) {
      const m = /^[-•✔✓*]\s+(.+)$/.exec(line);
      if (m) {
        if (proseLines.length) {
          paragraphs.push(proseLines.join(' '));
          proseLines.length = 0;
        }
        highlights.push(m[1]!.trim());
      } else {
        proseLines.push(line);
      }
    }
    if (proseLines.length) {
      paragraphs.push(proseLines.join(' '));
    }
  }

  return { paragraphs, highlights };
}
