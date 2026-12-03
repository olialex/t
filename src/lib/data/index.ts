import type { Storefront } from '../../types.ts';
import { demoStorefront } from './demo.ts';
import { fetchStorefront, fetchTenantSlugs } from './supabase.ts';
import { isValidTenantSlug } from '../urls.ts';

/**
 * Decide de qué comercio es la petición:
 * 1) subdominio  -> tienda-uno.midominio.com => "tienda-uno"
 * 2) si no hay subdominio (localhost, *.pages.dev) -> PUBLIC_TENANT_SLUG
 * (Se usará cuando se active PUBLIC_URL_MODE=subdomain; en modo "path" el comercio viene en la URL.)
 */
export function resolveTenantSlug(hostname: string, fallback = 'demo'): string {
  const host = hostname.split(':')[0]!.toLowerCase();
  const parts = host.split('.');
  const isIp = /^\d+(\.\d+){3}$/.test(host);
  const ignored = new Set(['www', 'localhost']);
  if (!isIp && parts.length >= 3 && !host.endsWith('.pages.dev') && !host.endsWith('.workers.dev')) {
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
  if (!import.meta.env.PUBLIC_SUPABASE_URL) {
    return slug === defaultTenantSlug() ? demoStorefront(slug) : null;
  }
  return fetchStorefront(slug);
}

export function defaultTenantSlug(): string {
  return import.meta.env.PUBLIC_TENANT_SLUG || 'demo';
}

/** Todas las tiendas publicadas (para robots.txt). Sin Supabase solo existe la de demostración. */
export async function listTenantSlugs(): Promise<string[]> {
  if (!import.meta.env.PUBLIC_SUPABASE_URL) return [defaultTenantSlug()];
  return fetchTenantSlugs();
}
