import type { APIRoute } from 'astro';
import { listTenantSlugs } from '../lib/data/index.ts';
import { siteOrigin } from '../lib/http.ts';
import { buildRobots } from '../lib/sitemap.ts';
import { envUrlMode } from '../lib/urls.ts';

export const GET: APIRoute = async ({ url }) =>
  new Response(buildRobots(siteOrigin(url), await listTenantSlugs(), envUrlMode()), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
