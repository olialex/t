import type { Storefront } from '../../types.ts';
import { demoStorefront } from './demo.ts';
import { fetchStorefront, fetchTenantSlugs } from './supabase.ts';
import { isValidTenantSlug } from '../urls.ts';
import { readEnv } from '../env.ts';

const PLATFORM_SUFFIXES = [
  '.pages.dev', '.workers.dev', '.a.run.app', '.run.app',
  '.vercel.app', '.netlify.app', '.onrender.com', '.fly.dev',
  '.up.railway.app', '.web.app', '.firebaseapp.com', '.localhost',
];

/**
 * Decide de qué comercio es la petición:
 * 1) subdominio  -> tienda-uno.midominio.com => "tienda-uno"
 * 2) si no hay subdominio (localhost, hosts de plataforma) -> PUBLIC_TENANT_SLUG
 * (Se usa cuando se activa PUBLIC_URL_MODE=subdomain; en modo "path" el comercio viene en la URL.)
 */
export function resolveTenantSlug(hostname: string, fallback = 'demo'): string {
  const host = hostname.split(':')[0]!.toLowerCase();
  const parts = host.split('.');
  const isIp = /^\d+(\.\d+){3}$/.test(host);
  const ignored = new Set(['www', 'localhost']);
  const isPlatform = PLATFORM_SUFFIXES.some((s) => host.endsWith(s));
  if (!isIp && parts.length >= 3 && !isPlatform) {
    const first = parts[0]!;
    if (!ignored.has(first) && /^[a-z0-9-]{1,40}$/.test(first)) return first;
  }
  return fallback;
}

/**
 * Devuelve la tienda del comercio `slug`, o null si no existe (la página responde 404).
 * Sin Supabase (modo demo) solo existe el comercio PUBLIC_TENANT_SLUG (por defecto "demo").
 */
export async function getStorefront(slug: string | undefined): Promise<Storefront | null> {
  if (!isValidTenantSlug(slug)) return null;
  if (!readEnv('PUBLIC_SUPABASE_URL')) {
    return slug === defaultTenantSlug() ? demoStorefront(slug) : null;
  }
  return fetchStorefront(slug);
}

export function defaultTenantSlug(): string {
  return readEnv('PUBLIC_TENANT_SLUG') || 'demo';
}

/** Todas las tiendas publicadas (para robots.txt). Sin Supabase solo existe la de demostración. */
export async function listTenantSlugs(): Promise<string[]> {
  if (!readEnv('PUBLIC_SUPABASE_URL')) return [defaultTenantSlug()];
  return fetchTenantSlugs();
}
