import type { APIRoute } from 'astro';
import { getStorefront } from '../../lib/data/index.ts';
import { siteOrigin } from '../../lib/http.ts';
import { buildSitemap } from '../../lib/sitemap.ts';
import { makeUrls, storeBase } from '../../lib/urls.ts';

export const GET: APIRoute = async ({ params, url }) => {
  const store = await getStorefront(params.tenant);
  if (!store) return new Response('Tienda no encontrada', { status: 404 });
  const urls = makeUrls(storeBase(store.config.slug));
  return new Response(buildSitemap(store, urls, siteOrigin(url)), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
