import type { Img, Product } from '../types.ts';
import { isOnSale } from './filters.ts';

export interface DescriptionContent {
  paragraphs: string[];
  highlights: string[];
}

/**
 * Devuelve la galería limpia (sin duplicados por `src` ni entradas vacías).
 * Si ninguna foto tiene `src`, devuelve lista vacía para mostrar un estado limpio.
 */
export function uniqueGallery(gallery: readonly Img[], fallback?: Img): Img[] {
  const seen = new Set<string>();
  const out: Img[] = [];
  for (const img of [...gallery, ...(fallback ? [fallback] : [])]) {
    const src = (img?.src ?? '').trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push({ src, alt: img.alt ?? '', ...(img.thumb ? { thumb: img.thumb } : {}) });
  }
  return out;
}

/** Porcentaje entero de ahorro cuando hay precio anterior mayor al actual. */
export function discountPercent(product: Pick<Product, 'price' | 'compareAtPrice'>): number | null {
  if (!isOnSale(product as Product) || !product.compareAtPrice || product.compareAtPrice <= 0) return null;
  const pct = Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100);
  return pct >= 2 ? pct : null;
}

/**
 * Resumen corto (máx. ~140 caracteres) para la vista rápida / preview:
 * muestra solo lo esencial para no abrumar; los detalles completos viven en la página del producto.
 */
export function previewSummary(description: string | undefined, subtitle: string | undefined, max = 140): string {
  const sub = (subtitle ?? '').trim();
  if (sub) return truncateWords(sub, max);
  const raw = (description ?? '').trim();
  if (!raw) return '';
  const firstBlock = raw
    .split(/\n+/)
    .map((line) => line.replace(/^[-•✔*]\s*/, '').trim())
    .find(Boolean);
  return firstBlock ? truncateWords(firstBlock, max) : '';
}

function truncateWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * Separa la descripción del producto en párrafos narrativos y puntos destacados
 * (líneas que empiezan con `-`, `•`, `✔` o `*`), para integrarlos visualmente sin muros de texto.
 */
export function parseDescriptionSections(description: string | undefined): DescriptionContent {
  const raw = (description ?? '').trim();
  if (!raw) return { paragraphs: [], highlights: [] };

  const paragraphs: string[] = [];
  const highlights: string[] = [];

  for (const block of raw.split(/\n{2,}/)) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const proseLines: string[] = [];
    for (const line of lines) {
      const m = /^[-•✔✓*]\s+(.+)$/.exec(line);
      if (m) {
        if (proseLines.length) {
          paragraphs.push(proseLines.join(' '));
          proseLines.length = 0;
        }
        highlights.push(m[1]!.trim());
      } else {
        proseLines.push(line);
      }
    }
    if (proseLines.length) {
      paragraphs.push(proseLines.join(' '));
    }
  }

  return { paragraphs, highlights };
}
