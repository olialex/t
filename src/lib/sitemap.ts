import type { Storefront } from '../types.ts';
import { resolveCollections } from './collections.ts';
import { categoryPage, categorySlug } from './filters.ts';
import type { StoreUrls, UrlMode } from './urls.ts';

/**
 * MAPA DEL SITIO (sitemap.xml) y ROBOTS.TXT
 * Lista solo lo que existe HOY y se puede indexar: inicio, catálogo, colecciones activas, categorías con
 * productos y productos. Lo oculto, vacío o fuera de temporada no aparece (y su dirección da 404).
 * Las variantes con filtros (?categoria=…) nunca se listan.
 */

export const SITEMAP_MAX_URLS = 50_000;

export const xmlEscape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** YYYY-MM-DD o null si la fecha no es válida. */
function day(iso: string | undefined): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

export function sitemapEntries(store: Storefront, urls: StoreUrls, origin: string, now: Date = new Date()): SitemapEntry[] {
  const abs = (path: string) => urls.absolute(path, origin);
  const entries: SitemapEntry[] = [{ loc: abs(urls.home()) }, { loc: abs(urls.catalog()) }, { loc: abs(urls.about()) }];

  const collections = resolveCollections(store, now);
  if (collections.length > 0) entries.push({ loc: abs(urls.collections()) });
  for (const c of collections) entries.push({ loc: abs(urls.collection(c.slug)) });

  for (const cat of store.categories) {
    if (categoryPage(store.categories, store.products, categorySlug(cat))) entries.push({ loc: abs(urls.category(categorySlug(cat))) });
  }
  for (const p of store.products) {
    const lastmod = day(p.createdAt);
    entries.push(lastmod ? { loc: abs(urls.product(p.slug)), lastmod } : { loc: abs(urls.product(p.slug)) });
  }
  return entries.slice(0, SITEMAP_MAX_URLS);
}

export function buildSitemap(store: Storefront, urls: StoreUrls, origin: string, now: Date = new Date()): string {
  const rows = sitemapEntries(store, urls, origin, now).map(
    (e) => `  <url><loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
}

/** robots.txt: deja pasar todo salvo el panel y apunta a los mapas del sitio. */
export function buildRobots(origin: string, tenantSlugs: string[], mode: UrlMode): string {
  const maps =
    mode === 'path'
      ? tenantSlugs.map((s) => `Sitemap: ${origin}/${s}/sitemap.xml`)
      : [`Sitemap: ${origin}/sitemap.xml`];
  return ['User-agent: *', 'Allow: /', 'Disallow: /admin', '', ...maps, ''].join('\n');
}
