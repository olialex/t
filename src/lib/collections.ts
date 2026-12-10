import type { Collection, HomeConfig, MerchandisingConfig, Product, SeoMeta, Storefront } from '../types.ts';
import { isOnSale } from './filters.ts';
import { DEFAULT_NEW_PRODUCT_DAYS, normalizeMerchandising, sortCollectionItems } from './merchandising.ts';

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
/** Un producto es «nuevo» durante estos días desde que se creó (valor por defecto si no se configura otro). */
export const NEWS_DAYS = DEFAULT_NEW_PRODUCT_DAYS;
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

/** Lo más reciente primero según los días configurados para novedades. */
export function newProducts(products: Product[], now: Date = new Date(), maxDays = NEWS_DAYS): Product[] {
  const limit = now.getTime() - maxDays * DAY;
  const dated = (p: Product) => (p.createdAt ? Date.parse(p.createdAt) : NaN);
  return products
    .filter((p) => {
      const t = dated(p);
      return Number.isFinite(t) ? t >= limit && t <= now.getTime() + DAY : /^nuev[oa]$/i.test((p.badge ?? '').trim());
    })
    .sort((a, b) => (dated(b) || 0) - (dated(a) || 0))
    .slice(0, NEWS_LIMIT);
}

/** Todas las colecciones que existen HOY para la tienda, ya ordenadas por reglas de estante. Orden: Novedades, Ofertas, manuales. */
export function resolveCollections(
  store: Pick<Storefront, 'collections' | 'products'> & {
    config: Pick<Storefront['config'], 'home'> & { merchandising?: Partial<MerchandisingConfig> | null };
  },
  now: Date = new Date(),
): ResolvedCollection[] {
  const nowMs = now.getTime();
  const byId = new Map(store.products.map((p) => [p.id, p]));
  const home: HomeConfig = store.config.home ?? { news: true, offers: true, collectionIds: [] };
  const merch = normalizeMerchandising(store.config.merchandising);

  const manual: ResolvedCollection[] = store.collections
    .filter((c) => isActiveNow(c, now))
    .map((c) => {
      const rawItems = c.productIds.map((id) => byId.get(id)).filter((p): p is Product => !!p);
      return {
        id: c.id,
        slug: c.slug,
        title: c.title,
        kicker: c.kicker,
        subtitle: c.subtitle,
        seo: c.seo,
        kind: 'manual' as const,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        items: sortCollectionItems(c.id, rawItems, c.merchandising, merch, nowMs),
      };
    })
    .filter((c) => c.items.length > 0);

  const taken = new Set(manual.map((c) => c.slug));
  const auto: ResolvedCollection[] = [];
  if (home.news && !taken.has(NEWS_SLUG)) {
    const newsRaw = newProducts(store.products, now, merch.newDays);
    const newsRule = merch.collectionRules?.['auto:news'] ?? { strategy: 'new-first' as const };
    auto.push({
      id: 'auto:news',
      slug: NEWS_SLUG,
      title: 'Novedades',
      kicker: 'Recién llegado',
      subtitle: 'Lo último que sumamos a la tienda.',
      kind: 'auto',
      items: sortCollectionItems('auto:news', newsRaw, newsRule, merch, nowMs),
    });
  }
  if (home.offers && !taken.has(OFFERS_SLUG)) {
    const offerRaw = store.products.filter((p) => isOnSale(p, nowMs));
    auto.push({
      id: 'auto:offers',
      slug: OFFERS_SLUG,
      title: 'Ofertas',
      kicker: 'Precios rebajados',
      subtitle: 'Aprovecha mientras duren.',
      kind: 'auto',
      items: sortCollectionItems('auto:offers', offerRaw, merch.collectionRules?.['auto:offers'], merch, nowMs),
    });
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
