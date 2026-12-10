/**
 * Lógica pura de slider por grupos para colecciones y cálculo de índice activo.
 *  - Escritorio (>= 860 px): grupos de 4 elementos por slide.
 *  - Móvil (< 860 px): grupos de 2 elementos por slide.
 *  - Máximo 5 slides; en el último slide, el último espacio se reemplaza por la card/botón «Ver más»
 *    (sin slide adicional al final) y se descartan los productos sobrantes que no completen grupo.
 */

export const SLIDER_DESKTOP_BREAKPOINT = 860;
export const SLIDER_DESKTOP_SIZE = 4;
export const SLIDER_MOBILE_SIZE = 2;
export const SLIDER_MAX_SLIDES = 5;

export type CollectionSlideCell<T> =
  | { kind: 'product'; product: T }
  | { kind: 'more' };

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

/**
 * Arma los slides de una colección para el inicio:
 *  - Si todos los productos caben en <= `maxSlides` y la cantidad es par (o solo hay 1), se muestran
 *    completos sin tarjeta «Ver más».
 *  - Si la cantidad es impar (>= 3) dentro del límite, oculta los últimos 2 productos y coloca «Ver más»
 *    al final para mantener grupos pares.
 *  - Si supera el máximo de espacios (`maxSlides * groupSize`), corta en `maxSlots - 1` productos + «Ver más».
 */
export function buildCollectionSlides<T>(
  items: readonly T[],
  groupSize: number,
  maxSlides: number = SLIDER_MAX_SLIDES,
  totalCount?: number,
): CollectionSlideCell<T>[][] {
  if (!items.length || !Number.isFinite(groupSize) || groupSize < 1 || !Number.isFinite(maxSlides) || maxSlides < 1) {
    return [];
  }
  const size = Math.floor(groupSize);
  const limit = Math.floor(maxSlides);
  const maxSlots = limit * size;
  const effectiveTotal = typeof totalCount === 'number' && totalCount > items.length ? totalCount : items.length;

  let productCount = items.length;
  let includeMore = false;

  if (effectiveTotal > maxSlots) {
    productCount = Math.min(items.length, Math.max(0, maxSlots - 1));
    includeMore = true;
  } else if (effectiveTotal === 1) {
    productCount = 1;
    includeMore = false;
  } else if (effectiveTotal % 2 === 0) {
    productCount = items.length;
    includeMore = false;
  } else {
    productCount = Math.max(1, items.length - 2);
    includeMore = true;
  }

  const cells: CollectionSlideCell<T>[] = items
    .slice(0, productCount)
    .map((product): CollectionSlideCell<T> => ({ kind: 'product', product }));
  if (includeMore) cells.push({ kind: 'more' });

  const slides: CollectionSlideCell<T>[][] = [];
  for (let i = 0; i < cells.length; i += size) {
    slides.push(cells.slice(i, i + size));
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

export function scrollLeftForSlide(offsets: readonly number[], index: number, fallbackWidth: number): number {
  return offsets[index] ?? index * fallbackWidth;
}

export interface CarouselControllerOptions {
  slideSelector: string;
  wrap?: boolean;
  getTotal: () => number;
  getIndex: () => number;
  setIndex: (index: number) => void;
}

export function createCarouselController(options: CarouselControllerOptions) {
  let track: HTMLElement | undefined;
  let lockedTarget: number | null = null;
  let lockTimer: ReturnType<typeof setTimeout> | undefined;

  function clearLock() {
    lockedTarget = null;
    if (lockTimer !== undefined) {
      clearTimeout(lockTimer);
      lockTimer = undefined;
    }
  }

  function slideOffsets(): number[] {
    if (!track) return [];
    return Array.from(track.querySelectorAll<HTMLElement>(options.slideSelector)).map((el) => el.offsetLeft);
  }

  function attach(el: HTMLElement | undefined) {
    track = el;
  }

  function reset() {
    clearLock();
    options.setIndex(0);
    if (track) track.scrollTo({ left: 0, behavior: 'auto' });
  }

  function goTo(index: number) {
    const total = options.getTotal();
    if (total <= 1) return;
    const clamped = clampSlideIndex(index, total, Boolean(options.wrap));
    options.setIndex(clamped);
    if (!track || track.clientWidth <= 0) return;
    const left = scrollLeftForSlide(slideOffsets(), clamped, track.clientWidth);
    lockedTarget = clamped;
    if (lockTimer !== undefined) clearTimeout(lockTimer);
    lockTimer = setTimeout(() => {
      lockedTarget = null;
      lockTimer = undefined;
    }, 650);
    track.scrollTo({ left, behavior: 'smooth' });
  }

  function onScroll() {
    if (!track || track.clientWidth <= 0) return;
    const offsets = slideOffsets();
    if (!offsets.length) return;
    if (lockedTarget !== null) {
      const targetLeft = scrollLeftForSlide(offsets, lockedTarget, track.clientWidth);
      if (Math.abs(track.scrollLeft - targetLeft) <= 2) clearLock();
      return;
    }
    const total = options.getTotal();
    const next = clampSlideIndex(nearestSlideIndex(track.scrollLeft, offsets), total, false);
    if (next !== options.getIndex()) options.setIndex(next);
  }

  function onScrollEnd() {
    clearLock();
    onScroll();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (options.getTotal() <= 1) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(options.getIndex() + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(options.getIndex() - 1);
    }
  }

  return { attach, goTo, onScroll, onScrollEnd, onKeyDown, reset, destroy: clearLock };
}
