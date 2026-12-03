import type { Collection, HomeConfig, Product, SeoMeta, Storefront } from '../types.ts';
import { isOnSale } from './filters.ts';

/**
 * COLECCIONES
 * Hay dos clases:
 *   - AUTOMÁTICAS: «Novedades» y «Ofertas». Se llenan solas (nadie las arma a mano).
 *   - MANUALES: las que arma el comerciante (con fechas opcionales para las de temporada).
 *
 * Regla de «oculta»: una colección oculta, vacía o fuera de fechas NO existe para la tienda:
 * no sale en el inicio, ni en /colecciones, ni en el mapa del sitio, y su dirección da 404.
 */

export const NEWS_SLUG = 'novedades';
export const OFFERS_SLUG = 'ofertas';
/** Un producto es «nuevo» durante estos días desde que se creó. */
export const NEWS_DAYS = 45;
export const NEWS_LIMIT = 12;
/** Máximo de colecciones en el inicio («menos es más»). */
export const HOME_MAX_SHELVES = 4;

export interface ResolvedCollection {
  id: string;
  slug: string;
  title: string;
  kicker?: string;
  subtitle?: string;
  seo?: SeoMeta;
  kind: 'auto' | 'manual';
  items: Product[];
  startsAt?: string;
  endsAt?: string;
}

const DAY = 86_400_000;

/** «2026-12-01» cuenta como el día completo: inicio a las 00:00 y fin a las 23:59:59 (hora del servidor). */
function parseDate(value: string | undefined, endOfDay: boolean): number | null {
  if (!value) return null;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00`) + (endOfDay ? DAY - 1 : 0) : Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

export function isActiveNow(c: Pick<Collection, 'startsAt' | 'endsAt'>, now: Date): boolean {
  const from = parseDate(c.startsAt, false);
  const to = parseDate(c.endsAt, true);
  const t = now.getTime();
  return !(from !== null && t < from) && !(to !== null && t > to);
}

/** Lo más reciente primero. Sin fecha, solo cuenta si el comerciante le puso la etiqueta «Nuevo». */
export function newProducts(products: Product[], now: Date = new Date()): Product[] {
  const limit = now.getTime() - NEWS_DAYS * DAY;
  const dated = (p: Product) => (p.createdAt ? Date.parse(p.createdAt) : NaN);
  return products
    .filter((p) => {
      const t = dated(p);
      return Number.isFinite(t) ? t >= limit && t <= now.getTime() + DAY : /^nuev[oa]$/i.test((p.badge ?? '').trim());
    })
    .sort((a, b) => (dated(b) || 0) - (dated(a) || 0))
    .slice(0, NEWS_LIMIT);
}

/** Todas las colecciones que existen HOY para la tienda, ya con sus productos. Orden: Novedades, Ofertas, manuales. */
export function resolveCollections(
  store: Pick<Storefront, 'collections' | 'products'> & { config: Pick<Storefront['config'], 'home'> },
  now: Date = new Date(),
): ResolvedCollection[] {
  const byId = new Map(store.products.map((p) => [p.id, p]));
  const home: HomeConfig = store.config.home ?? { news: true, offers: true, collectionIds: [] };

  const manual: ResolvedCollection[] = store.collections
    .filter((c) => isActiveNow(c, now))
    .map((c) => ({
      id: c.id, slug: c.slug, title: c.title, kicker: c.kicker, subtitle: c.subtitle, seo: c.seo,
      kind: 'manual' as const, startsAt: c.startsAt, endsAt: c.endsAt,
      items: c.productIds.map((id) => byId.get(id)).filter((p): p is Product => !!p),
    }))
    .filter((c) => c.items.length > 0);

  const taken = new Set(manual.map((c) => c.slug));
  const auto: ResolvedCollection[] = [];
  if (home.news && !taken.has(NEWS_SLUG)) {
    auto.push({ id: 'auto:news', slug: NEWS_SLUG, title: 'Novedades', kicker: 'Recién llegado', subtitle: 'Lo último que sumamos a la tienda.', kind: 'auto', items: newProducts(store.products, now) });
  }
  if (home.offers && !taken.has(OFFERS_SLUG)) {
    auto.push({ id: 'auto:offers', slug: OFFERS_SLUG, title: 'Ofertas', kicker: 'Precios rebajados', subtitle: 'Aprovecha mientras duren.', kind: 'auto', items: store.products.filter(isOnSale) });
  }
  return [...auto.filter((c) => c.items.length > 0), ...manual];
}

export function findCollection(all: ResolvedCollection[], slug: string | undefined): ResolvedCollection | undefined {
  return all.find((c) => c.slug === slug);
}

/** Colecciones del inicio, en orden: Novedades, Ofertas y las elegidas por el comercio (premium). */
export function homeShelves(all: ResolvedCollection[], home: HomeConfig | undefined, max = HOME_MAX_SHELVES): ResolvedCollection[] {
  const autos = all.filter((c) => c.kind === 'auto');
  const picked = [...new Set(home?.collectionIds ?? [])].map((id) => all.find((c) => c.kind === 'manual' && c.id === id)).filter((c): c is ResolvedCollection => !!c);
  return [...autos, ...picked].slice(0, max);
}

export interface CollectionSection {
  id: 'featured' | 'seasonal' | 'all';
  title: string;
  hint: string;
  collections: ResolvedCollection[];
}

/**
 * Secciones de la página /colecciones. Una colección sale una sola vez:
 *   Destacadas: las automáticas y las que el comercio puso en su inicio.
 *   De temporada: las que tienen fechas.
 *   Todas las colecciones: el resto.
 */
export function collectionSections(all: ResolvedCollection[], home: HomeConfig | undefined): CollectionSection[] {
  const shown = new Set<string>();
  const take = (list: ResolvedCollection[]) => list.filter((c) => !shown.has(c.id)).map((c) => (shown.add(c.id), c));
  const featured = take([...all.filter((c) => c.kind === 'auto'), ...homeShelves(all, home, 99).filter((c) => c.kind === 'manual')]);
  const seasonal = take(all.filter((c) => c.startsAt || c.endsAt));
  const rest = take(all);
  return ([
    { id: 'featured', title: 'Destacadas', hint: 'Lo que no te puedes perder', collections: featured },
    { id: 'seasonal', title: 'De temporada', hint: 'Disponibles por tiempo limitado', collections: seasonal },
    { id: 'all', title: 'Todas las colecciones', hint: 'Explora el resto', collections: rest },
  ] as CollectionSection[]).filter((s) => s.collections.length > 0);
}

/** «Hasta el 31 dic» / «Desde el 1 dic» / «1 dic – 31 dic». Vacío si no hay fechas. */
export function seasonLabel(c: Pick<Collection, 'startsAt' | 'endsAt'>, locale = 'es'): string {
  const fmt = (v: string) => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : Date.parse(v);
    return Number.isFinite(t) ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t) : '';
  };
  const from = c.startsAt ? fmt(c.startsAt) : '';
  const to = c.endsAt ? fmt(c.endsAt) : '';
  if (from && to) return `${from} – ${to}`;
  if (to) return `Hasta el ${to}`;
  if (from) return `Desde el ${from}`;
  return '';
}
