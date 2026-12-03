import type { Product, SeoMeta, StoreConfig } from '../types.ts';
import { isOnSale } from './filters.ts';
import { formatPrice } from './format.ts';
import { DESCRIPTION_MAX, plainText, titleWith, truncate } from './seo.ts';

/**
 * ASISTENTE DE SEO
 * Escribe título, descripción y texto de las fotos (alt) para buscadores y redes.
 *
 * Hoy funciona POR PLANTILLA (sin IA, sin costo, siempre disponible). Cuando se conecte un modelo real
 * solo hay que devolver otra implementación de `SeoGenerator` en `getSeoGenerator()`:
 * el panel no cambia. El comerciante siempre puede editar lo que el asistente escribió.
 */

export interface SeoSuggestion {
  title: string;
  description: string;
}

export interface ProductSeoInput {
  product: Pick<Product, 'name' | 'subtitle' | 'description' | 'price' | 'compareAtPrice' | 'options' | 'inStock'>;
  categoryName?: string;
  config: Pick<StoreConfig, 'name' | 'money'>;
}

export type PageKind = 'home' | 'catalog' | 'collections';

export interface PageSeoInput {
  kind: PageKind;
  config: Pick<StoreConfig, 'name' | 'tagline' | 'catalog'>;
  productCount: number;
  /** Nombres de categorías (para catálogo) o de colecciones (para colecciones). */
  names: string[];
}

export interface SeoGenerator {
  /** 'template' = plantilla; 'ai' = modelo real (futuro). */
  readonly kind: 'template' | 'ai';
  product(input: ProductSeoInput): Promise<SeoSuggestion & { alt: string }>;
  page(input: PageSeoInput): Promise<SeoSuggestion>;
}

const firstSentence = (text: string, max = 110): string => {
  const clean = plainText(text);
  const m = clean.match(/^.*?[.!?…](?=\s|$)/);
  return truncate(m && m[0].length >= 12 ? m[0] : clean, max);
};

export function productSuggestion(input: ProductSeoInput): SeoSuggestion & { alt: string } {
  const { product, categoryName, config } = input;
  const name = plainText(product.name);
  const title = titleWith(categoryName ? `${name} – ${categoryName}` : name, config.name);

  const parts: string[] = [];
  const lead = firstSentence(product.description || product.subtitle || '');
  if (lead) parts.push(/[.!?…]$/.test(lead) ? lead : `${lead}.`);
  const opt = product.options?.find((o) => o.values.length > 0);
  if (opt) parts.push(`Disponible en ${opt.name.toLowerCase()}: ${opt.values.slice(0, 4).map((v) => v.label).join(', ')}.`);
  parts.push(
    product.compareAtPrice && isOnSale(product as Product)
      ? `Oferta: ${formatPrice(product.price, config.money)} (antes ${formatPrice(product.compareAtPrice, config.money)}).`
      : `Precio: ${formatPrice(product.price, config.money)}.`,
  );
  parts.push(product.inStock ? `Pídelo por WhatsApp en ${config.name}.` : `Consulta la disponibilidad por WhatsApp en ${config.name}.`);

  const alt = categoryName ? `${name}, ${categoryName.toLowerCase()}` : name;
  return { title, description: truncate(parts.join(' '), DESCRIPTION_MAX), alt };
}

export function pageSuggestion(input: PageSeoInput): SeoSuggestion {
  const { kind, config, productCount, names } = input;
  const list = names.slice(0, 4).join(', ');
  if (kind === 'home') {
    const tag = plainText(config.tagline ?? '');
    return {
      title: truncate(tag ? `${config.name} – ${tag}` : config.name, 60),
      description: truncate(`${tag ? `${tag}. ` : ''}Catálogo online de ${config.name}: elige tus productos y haz tu pedido por WhatsApp.`, DESCRIPTION_MAX),
    };
  }
  if (kind === 'catalog') {
    return {
      title: titleWith(config.catalog.title, config.name),
      description: truncate(`${productCount} productos en ${config.name}${list ? `: ${list}` : ''}. Elige y pide por WhatsApp.`, DESCRIPTION_MAX),
    };
  }
  return {
    title: titleWith('Colecciones', config.name),
    description: truncate(`Explora las colecciones de ${config.name}${list ? `: ${list}` : ''}. Encuentra lo que buscas más rápido.`, DESCRIPTION_MAX),
  };
}

/** Texto alternativo de cada foto: la principal usa `base`; las demás añaden "vista 2", "vista 3"… */
export function imageAlts(base: string, count: number): string[] {
  const clean = plainText(base);
  return Array.from({ length: count }, (_, i) => (i === 0 ? clean : `${clean} – vista ${i + 1}`));
}

export const templateGenerator: SeoGenerator = {
  kind: 'template',
  async product(input) {
    return productSuggestion(input);
  },
  async page(input) {
    return pageSuggestion(input);
  },
};

/** Punto único para cambiar a un modelo de IA real más adelante. */
export function getSeoGenerator(): SeoGenerator {
  return templateGenerator;
}

/** Quita campos vacíos; si no queda nada devuelve undefined (así no se guardan `{}` ni textos en blanco). */
export function cleanSeo(value: SeoMeta | undefined): SeoMeta | undefined {
  if (!value) return undefined;
  const out: SeoMeta = {};
  if (value.title?.trim()) out.title = value.title.trim();
  if (value.description?.trim()) out.description = value.description.trim();
  if (value.image?.src) out.image = value.image;
  return Object.keys(out).length ? out : undefined;
}
