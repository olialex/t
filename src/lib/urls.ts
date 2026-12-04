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

export function isExternalHref(href: unknown): boolean {
  if (typeof href !== 'string') return false;
  return /^https?:\/\//i.test(href.trim());
}

/** Valida y normaliza una URL externa pegada por el comerciante (bloquea esquemas peligrosos). */
export function normalizeExternalHref(raw: unknown): { ok: true; href: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Escribe una URL válida.' };
  const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!trimmed) return { ok: false, error: 'Pega una URL externa (ej. https://ejemplo.com).' };
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return { ok: false, error: 'Solo se permiten enlaces que empiecen por https:// o http://.' };
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Solo se permiten enlaces http:// o https://.' };
    }
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return { ok: false, error: 'La dirección web no parece válida (ej. https://ejemplo.com).' };
    }
    return { ok: true, href: parsed.toString() };
  } catch {
    return { ok: false, error: 'La dirección web no parece válida (ej. https://ejemplo.com).' };
  }
}

export interface InternalDestination {
  value: string;
  label: string;
  group: 'Páginas' | 'Secciones del inicio' | 'Categorías' | 'Colecciones';
}

export function buildInternalDestinations(
  categories: { id: string; slug?: string; name: string; parentId: string | null }[],
  collections: { id: string; slug: string; title: string }[],
  options?: { includeWhatsApp?: boolean },
): InternalDestination[] {
  const list: InternalDestination[] = [
    ...(options?.includeWhatsApp ? [{ value: '#', label: 'Chat directo de WhatsApp', group: 'Páginas' as const }] : []),
    { value: '/catalogo', label: 'Catálogo completo', group: 'Páginas' },
    { value: '/colecciones', label: 'Todas las colecciones', group: 'Páginas' },
    { value: '/colecciones/novedades', label: 'Colección: Novedades', group: 'Páginas' },
    { value: '/colecciones/ofertas', label: 'Colección: Ofertas', group: 'Páginas' },
    { value: '/nosotros', label: 'Página: Sobre nosotros', group: 'Páginas' },
    { value: '/', label: 'Inicio de la tienda', group: 'Páginas' },
    { value: '#catalogo', label: 'Bajar a: Catálogo', group: 'Secciones del inicio' },
    { value: '#colecciones', label: 'Bajar a: Colecciones', group: 'Secciones del inicio' },
    { value: '#nosotros', label: 'Bajar a: Sobre nosotros', group: 'Secciones del inicio' },
  ];

  const seen = new Set(list.map((d) => d.value));
  const parents = categories.filter((c) => !c.parentId);
  for (const p of parents) {
    const slug = p.slug || p.id;
    const val = `/catalogo/${slug}`;
    if (!seen.has(val)) {
      seen.add(val);
      list.push({ value: val, label: `Categoría: ${p.name}`, group: 'Categorías' });
    }
    for (const child of categories.filter((c) => c.parentId === p.id)) {
      const cSlug = child.slug || child.id;
      const cVal = `/catalogo/${cSlug}`;
      if (!seen.has(cVal)) {
        seen.add(cVal);
        list.push({ value: cVal, label: `Subcategoría: ${p.name} › ${child.name}`, group: 'Categorías' });
      }
    }
  }

  for (const col of collections) {
    const val = `/colecciones/${col.slug || col.id}`;
    if (!seen.has(val)) {
      seen.add(val);
      list.push({ value: val, label: `Colección: ${col.title}`, group: 'Colecciones' });
    }
  }

  return list;
}
