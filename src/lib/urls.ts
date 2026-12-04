/**
 * ENLACES DE LA TIENDA (un solo lugar)
 * Toda dirección interna se construye aquí. Así, pasar de
 *     midominio.com/<cliente>/producto/taza      (modo "path", primera versión)
 * a  <cliente>.midominio.com/producto/taza        (modo "subdomain", más adelante)
 * es cambiar PUBLIC_URL_MODE, sin tocar componentes.
 *
 * Las islas de Svelte no pueden recibir funciones como props, por eso lo que viaja es `base`
 * (un texto: "/demo" o "") y cada componente arma sus enlaces con makeUrls(base).
 */

import { readEnv } from './env.ts';

export type UrlMode = 'path' | 'subdomain';

/** Nombres que no puede usar un comercio porque chocan con rutas del sistema. */
export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'assets', '_astro', 'favicon', 'robots', 'sitemap', 'colecciones', 'catalogo', 'producto', '404', 'demo-assets',
  // Reservados también por la base de datos (constraint tenants_slug_reserved)
  'panel', 'plataforma', 'login', 'auth', 't', 'www',
]);

export function isValidTenantSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug) && !RESERVED_SLUGS.has(slug);
}

/** Modo configurado en .env (PUBLIC_URL_MODE). Por defecto "path". */
export function envUrlMode(): UrlMode {
  return readEnv('PUBLIC_URL_MODE') === 'subdomain' ? 'subdomain' : 'path';
}

/** Prefijo de todas las direcciones de un comercio: "/demo" en modo path, "" en modo subdomain. */
export function storeBase(slug: string, mode: UrlMode = envUrlMode()): string {
  return mode === 'path' ? `/${slug}` : '';
}

export type QueryValue = string | number | boolean | null | undefined;

function query(params?: Record<string, QueryValue>): string {
  if (!params) return '';
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) usp.set(k, String(v));
  const s = usp.toString();
  return s ? `?${s}` : '';
}

export interface StoreUrls {
  readonly base: string;
  /** Inicio de la tienda. */
  home(): string;
  /** Página del catálogo (/catalogo). Los filtros van en la URL y no crean páginas indexables. */
  catalog(params?: Record<string, QueryValue>): string;
  /** Página de una categoría (/catalogo/<slug>), indexable. */
  category(slug: string): string;
  /** Página «Nosotros» (/nosotros), indexable. */
  about(): string;
  collections(): string;
  collection(slug: string): string;
  product(slug: string): string;
  /** Convierte un enlace guardado en la configuración ("/colecciones", "#nosotros"…) a uno real. */
  resolve(href: string): string;
  /** Quita el prefijo del comercio de una ruta del navegador: "/demo/colecciones" -> "/colecciones". */
  strip(pathname: string): string;
  /** Dirección completa (para canonical, Open Graph y sitemap). */
  absolute(path: string, origin: string): string;
}

export function makeUrls(base: string): StoreUrls {
  const b = base.replace(/\/+$/, '');
  const home = () => b || '/';
  return {
    base: b,
    home,
    catalog: (params) => `${b}/catalogo${query(params)}`,
    category: (slug) => `${b}/catalogo/${encodeURIComponent(slug)}`,
    about: () => `${b}/nosotros`,
    collections: () => `${b}/colecciones`,
    collection: (slug) => `${b}/colecciones/${encodeURIComponent(slug)}`,
    product: (slug) => `${b}/producto/${encodeURIComponent(slug)}`,
    resolve(href) {
      const h = (href ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
      if (h === '' || h === '/') return home();
      if (/^\/\//.test(h)) return h; // //cdn…
      if (/^[a-z][a-z0-9+.-]*:/i.test(h)) {
        return /^(?:https?:|mailto:|tel:)/i.test(h) ? h : home();
      }
      if (h.startsWith('#') || h.startsWith('?')) return `${b}${h}` || `/${h}`;
      if (h.startsWith('/')) return `${b}${h.replace(/^\/(?=[#?])/, '')}` || '/';
      return h; // enlace relativo: se deja tal cual
    },
    strip(pathname) {
      if (!b) return pathname || '/';
      if (pathname === b) return '/';
      return pathname.startsWith(`${b}/`) ? pathname.slice(b.length) : pathname;
    },
    absolute(path, origin) {
      if (/^https?:\/\//i.test(path)) return path;
      return `${origin.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
    },
  };
}

/** Limpia una URL para usarla dentro de CSS `background-image:url("…")`. Rechaza esquemas peligrosos o escapes CSS. */
export function safeCssBgUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\u0000-\u001f\u007f\\]/g, '').trim();
  if (!s) return null;
  const allowed =
    /^https?:\/\//i.test(s) ||
    s.startsWith('/') ||
    /^data:image\/(?:webp|png|jpeg|jpg|gif|avif);base64,[a-z0-9+/=]+$/i.test(s);
  if (!allowed || /^\/\//.test(s)) return null;
  return s.replace(/"/g, '%22').replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');
}
