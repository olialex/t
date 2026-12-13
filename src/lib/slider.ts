/**
 * Lógica pura de slider por grupos para colecciones y cálculo de índice activo.
 *  - Escritorio (>= 860 px): grupos de 4 elementos por slide.
 *  - Móvil (< 860 px): grupos de 2 elementos por slide.
 *  - Máximo 5 slides; si no caben todos, el último espacio es la card «Ver más».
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

export interface CollectionPlan<T> {
  slides: CollectionSlideCell<T>[][];
  /** ¿Hay más productos que no caben? (se muestra el enlace de la cabecera; la tarjeta «Ver más» solo sale al pasar el tope). */
  hasMore: boolean;
}

/**
 * Arma los slides de una colección para el inicio:
 *  - Cada slide tiene un número PAR de espacios (4 en escritorio, 2 en móvil) y hay 5 slides como máximo.
 *  - Si todos los productos caben en esos slides, se muestran TODOS y no hay «Ver más».
 *    Con 3 productos en escritorio van los 3 en el primer slide.
 *  - Excepción: si el último slide quedaría con solo 1 o 2 productos (en escritorio, con más de un slide),
 *    esos sobrantes no se muestran y solo queda el enlace de la cabecera.
 *  - Si hay más de 5 slides de productos, el último espacio pasa a ser la tarjeta «Ver más».
 */
export function planCollectionSlides<T>(
  items: readonly T[],
  groupSize: number,
  maxSlides: number = SLIDER_MAX_SLIDES,
  totalCount?: number,
): CollectionPlan<T> {
  if (!items.length || !Number.isFinite(groupSize) || groupSize < 1 || !Number.isFinite(maxSlides) || maxSlides < 1) {
    return { slides: [], hasMore: false };
  }
  const size = Math.floor(groupSize);
  const maxSlots = Math.floor(maxSlides) * size;
  const total = typeof totalCount === 'number' && totalCount > items.length ? totalCount : items.length;

  let shown = items.length;
  let moreCard = false;
  let hasMore = total > items.length;

  if (total > maxSlots) {
    shown = Math.min(items.length, Math.max(0, maxSlots - 1));
    moreCard = true;
    hasMore = true;
  } else if (total > size) {
    const leftover = total % size;
    if (size > 2 && (leftover === 1 || leftover === 2)) {
      shown = Math.min(items.length, total - leftover);
      hasMore = true;
    }
  }

  const cells: CollectionSlideCell<T>[] = items
    .slice(0, shown)
    .map((product): CollectionSlideCell<T> => ({ kind: 'product', product }));
  if (moreCard) cells.push({ kind: 'more' });

  const slides: CollectionSlideCell<T>[][] = [];
  for (let i = 0; i < cells.length; i += size) slides.push(cells.slice(i, i + size));
  return { slides, hasMore };
}

export function buildCollectionSlides<T>(
  items: readonly T[],
  groupSize: number,
  maxSlides: number = SLIDER_MAX_SLIDES,
  totalCount?: number,
): CollectionSlideCell<T>[][] {
  return planCollectionSlides(items, groupSize, maxSlides, totalCount).slides;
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
