import type { Category, Img, Product, StoreConfig } from '../types.ts';
import type { StoreUrls } from './urls.ts';
import { formatPrice } from './format.ts';

/**
 * SEO + OPEN GRAPH (todo puro y probado)
 * Aquí se decide qué título, descripción, imagen y datos estructurados lleva cada página.
 * El componente Seo.astro solo los dibuja dentro de <head>.
 */

export interface PageSeo {
  title: string;
  description: string;
  /** Dirección completa y única de la página (la que debe indexar Google). */
  canonical: string;
  /** Imagen para compartir, siempre con dirección completa. */
  image?: string;
  imageAlt?: string;
  type: 'website' | 'product';
  siteName: string;
  /** Formato de Open Graph: es_VE */
  locale: string;
  noindex: boolean;
  product?: { price: number; currency: string; availability: 'in stock' | 'out of stock' };
  jsonLd: Record<string, unknown>[];
}

// ---------- Textos ----------

/** Limpia espacios, saltos de línea y etiquetas. */
export function plainText(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Recorta sin partir palabras y añade "…" si hubo recorte. */
export function truncate(text: string, max: number): string {
  const t = plainText(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;

/** "Nombre | Tienda", recortando el nombre si no cabe en 60 caracteres. */
export function titleWith(name: string, store: string): string {
  const full = `${plainText(name)} | ${store}`;
  if (full.length <= TITLE_MAX) return full;
  const room = TITLE_MAX - store.length - 3;
  return room >= 12 ? `${truncate(name, room)} | ${store}` : truncate(name, TITLE_MAX);
}

export function localeFor(config: StoreConfig): string {
  const raw = (config.money.locale || config.lang || 'es').replace('-', '_');
  return raw.includes('_') ? raw : raw === 'es' ? 'es_VE' : raw;
}

export function currencyFor(config: StoreConfig): string {
  return (config.money.currency || 'USD').toUpperCase();
}

/** Convierte una ruta o URL en dirección completa. Descarta data: (no sirven para redes). */
export function absoluteUrl(value: string | undefined, origin: string): string | undefined {
  if (!value) return undefined;
  if (value.startsWith('data:')) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('//')) return `https:${value}`;
  return `${origin.replace(/\/+$/, '')}${value.startsWith('/') ? value : `/${value}`}`;
}

/** JSON para <script type="application/ld+json">: evita que un texto cierre la etiqueta. */
export function safeJson(data: unknown): string {
  const LS = String.fromCharCode(0x2028);
  const PS = String.fromCharCode(0x2029);
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .split(LS).join('\\u2028')
    .split(PS).join('\\u2029');
}

// ---------- Páginas ----------

export interface Crumb {
  name: string;
  /** Ruta interna ya resuelta (con prefijo del comercio). */
  path: string;
}

export function breadcrumbJsonLd(crumbs: Crumb[], origin: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path, origin),
    })),
  };
}

interface BaseInput {
  config: StoreConfig;
  urls: StoreUrls;
  origin: string;
}

function defaultImage(config: StoreConfig, origin: string): { image?: string; imageAlt?: string } {
  const img = config.seo.image ?? config.logo ?? config.hero.image;
  return { image: absoluteUrl(img?.src, origin), imageAlt: img?.alt || config.name };
}

/** SEO de cualquier página sencilla (inicio, colecciones…). */
export function pageSeo(
  input: BaseInput & { title?: string; description?: string; path: string; image?: Img; noindex?: boolean; jsonLd?: Record<string, unknown>[] },
): PageSeo {
  const { config, urls, origin } = input;
  const fallback = defaultImage(config, origin);
  const own = absoluteUrl(input.image?.src, origin);
  return {
    title: input.title ? truncate(input.title, TITLE_MAX + 10) : config.seo.title,
    description: truncate(input.description || config.seo.description, DESCRIPTION_MAX),
    canonical: urls.absolute(input.path, origin),
    image: own ?? fallback.image,
    imageAlt: own ? input.image?.alt : fallback.imageAlt,
    type: 'website',
    siteName: config.name,
    locale: localeFor(config),
    noindex: !!input.noindex,
    jsonLd: input.jsonLd ?? [],
  };
}

/** Descripción automática cuando el comerciante no escribió una. */
export function autoProductDescription(product: Pick<Product, 'name' | 'subtitle' | 'description' | 'price'>, config: Pick<StoreConfig, 'name' | 'money'>): string {
  const lead = plainText(product.description) || plainText(product.subtitle) || product.name;
  const parts = [
    /[.!?…]$/.test(lead) ? lead : `${lead}.`,
    `Precio: ${formatPrice(product.price, config.money)}.`,
    `Pídelo por WhatsApp en ${config.name}.`,
  ];
  return truncate(parts.join(' '), DESCRIPTION_MAX);
}

/** SEO de la página de un producto: textos, Open Graph de producto y datos estructurados de Google. */
export function productSeo(
  input: BaseInput & { product: Product; crumbs: Crumb[]; categoryName?: string },
): PageSeo {
  const { product, config, urls, origin } = input;
  const path = urls.product(product.slug);
  const canonical = urls.absolute(path, origin);
  const shareImg = product.seo?.image ?? product.gallery[0] ?? product.image;
  const image = absoluteUrl(shareImg?.src, origin) ?? defaultImage(config, origin).image;
  const images = (product.gallery.length ? product.gallery : [product.image])
    .map((i) => absoluteUrl(i.src, origin))
    .filter((v): v is string => !!v);
  const title = product.seo?.title ? truncate(product.seo.title, TITLE_MAX + 10) : titleWith(product.name, config.name);
  const description = product.seo?.description ? truncate(product.seo.description, DESCRIPTION_MAX) : autoProductDescription(product, config);
  const currency = currencyFor(config);
  const availability = product.inStock ? 'in stock' : 'out of stock';

  const productLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description,
    url: canonical,
    ...(images.length ? { image: images } : {}),
    ...(product.categoryId && input.categoryName ? { category: input.categoryName } : {}),
    offers: {
      '@type': 'Offer',
      url: canonical,
      price: product.price.toFixed(2),
      priceCurrency: currency,
      availability: `https://schema.org/${product.inStock ? 'InStock' : 'OutOfStock'}`,
      seller: { '@type': 'Organization', name: config.name },
    },
  };

  return {
    title,
    description,
    canonical,
    image,
    imageAlt: shareImg?.alt || product.name,
    type: 'product',
    siteName: config.name,
    locale: localeFor(config),
    noindex: false,
    product: { price: product.price, currency, availability },
    jsonLd: [productLd, breadcrumbJsonLd(input.crumbs, origin)],
  };
}

/** Datos de Google para el inicio: quién es el comercio. */
export function siteJsonLd(config: StoreConfig, urls: StoreUrls, origin: string): Record<string, unknown>[] {
  const url = urls.absolute(urls.home(), origin);
  const logo = absoluteUrl(config.logo?.src, origin);
  return [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: config.name, url, inLanguage: config.lang },
    { '@context': 'https://schema.org', '@type': 'Organization', name: config.name, url, ...(logo ? { logo } : {}) },
  ];
}

// ---------- Páginas relacionadas de un producto ----------

/** Ruta de categorías de la raíz hasta la del producto (para migas de pan). */
export function categoryTrail(categories: Category[], categoryId: string): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const trail: Category[] = [];
  const seen = new Set<string>();
  let cur = byId.get(categoryId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    trail.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return trail;
}

/** Productos parecidos: misma categoría primero, luego la categoría padre. Disponibles antes que agotados. */
export function relatedProducts(products: Product[], product: Product, categories: Category[], limit = 4): Product[] {
  const trail = categoryTrail(categories, product.categoryId);
  const parentId = trail.length > 1 ? trail[0]!.id : undefined;
  const siblingIds = new Set(
    parentId ? categories.filter((c) => c.id === parentId || c.parentId === parentId).map((c) => c.id) : [],
  );
  const rank = (p: Product) => (p.categoryId === product.categoryId ? 0 : siblingIds.has(p.categoryId) ? 1 : 2);
  return products
    .filter((p) => p.id !== product.id && rank(p) < 2)
    .sort((a, b) => rank(a) - rank(b) || Number(b.inStock) - Number(a.inStock))
    .slice(0, limit);
}

/** Busca el producto por su enlace actual o, si no, por uno anterior (para redirigir). */
export function findProductBySlug(
  products: Product[],
  slug: string,
): { product: Product; redirect: boolean } | null {
  const current = products.find((p) => p.slug === slug);
  if (current) return { product: current, redirect: false };
  const moved = products.find((p) => p.previousSlugs?.includes(slug));
  return moved ? { product: moved, redirect: true } : null;
}

/** Lista de productos de una página (colección, categoría): ayuda a Google a entender de qué trata. */
export function itemListJsonLd(products: Product[], urls: StoreUrls, origin: string, limit = 24): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: products.slice(0, limit).map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: urls.absolute(urls.product(p.slug), origin),
      name: p.name,
    })),
  };
}

/** Página «Nosotros»: AboutPage + Organization con las redes (`sameAs`) para que los buscadores las relacionen. */
export function aboutJsonLd(config: StoreConfig, urls: StoreUrls, origin: string): Record<string, unknown>[] {
  const url = urls.absolute(urls.about(), origin);
  const logo = absoluteUrl(config.logo?.src, origin);
  const sameAs = (config.about.socials ?? []).map((s) => s.href).filter((h) => /^https?:\/\//i.test(h));
  return [
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: plainText(config.about.title) || config.name, url, inLanguage: config.lang },
    { '@context': 'https://schema.org', '@type': 'Organization', name: config.name, url: urls.absolute(urls.home(), origin), ...(logo ? { logo } : {}), ...(sameAs.length ? { sameAs } : {}) },
  ];
}
