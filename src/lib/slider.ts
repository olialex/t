/**
 * Lógica pura de slider por grupos para colecciones y cálculo de índice activo.
 *  - Escritorio (>= 860 px): grupos de 4 elementos por slide.
 *  - Móvil (< 860 px): grupos de 2 elementos por slide.
 *  - Máximo 5 slides de contenido (+ 1 slide final adicional solo con botón «Ver más»).
 *  - Si un grupo al final queda incompleto, se descarta (no se muestran slides parciales).
 */

export const SLIDER_DESKTOP_BREAKPOINT = 860;
export const SLIDER_DESKTOP_SIZE = 4;
export const SLIDER_MOBILE_SIZE = 2;
export const SLIDER_MAX_SLIDES = 5;

export function sliderGroupSize(isDesktop: boolean): number {
  return isDesktop ? SLIDER_DESKTOP_SIZE : SLIDER_MOBILE_SIZE;
}

export function chunkCompleteSlides<T>(
  items: readonly T[],
  groupSize: number,
  maxSlides: number = SLIDER_MAX_SLIDES,
): T[][] {
  if (!Number.isFinite(groupSize) || groupSize < 1 || !Number.isFinite(maxSlides) || maxSlides < 1) {
    return [];
  }
  const size = Math.floor(groupSize);
  const limit = Math.floor(maxSlides);
  const completeCount = Math.min(limit, Math.floor(items.length / size));
  const slides: T[][] = [];
  for (let i = 0; i < completeCount; i += 1) {
    slides.push(items.slice(i * size, (i + 1) * size));
  }
  return slides;
}

export function clampSlideIndex(index: number, total: number, wrap = false): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const count = Math.floor(total);
  const clean = Number.isFinite(index) ? Math.trunc(index) : 0;
  if (wrap) return ((clean % count) + count) % count;
  return Math.max(0, Math.min(count - 1, clean));
}

export function nearestSlideIndex(scrollLeft: number, offsets: readonly number[]): number {
  if (!offsets.length || !Number.isFinite(scrollLeft)) return 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < offsets.length; i += 1) {
    const dist = Math.abs(offsets[i]! - scrollLeft);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}
