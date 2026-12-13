import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLIDER_DESKTOP_BREAKPOINT,
  SLIDER_DESKTOP_SIZE,
  SLIDER_MAX_SLIDES,
  SLIDER_MOBILE_SIZE,
  buildCollectionSlides,
  planCollectionSlides,
  chunkCompleteSlides,
  clampSlideIndex,
  createCarouselController,
  nearestSlideIndex,
  scrollLeftForSlide,
  sliderGroupSize,
} from '../src/lib/slider.ts';

test('sliderGroupSize devuelve 4 en escritorio y 2 en móvil', () => {
  assert.equal(SLIDER_DESKTOP_BREAKPOINT, 860);
  assert.equal(SLIDER_DESKTOP_SIZE, 4);
  assert.equal(SLIDER_MOBILE_SIZE, 2);
  assert.equal(SLIDER_MAX_SLIDES, 5);
  assert.equal(sliderGroupSize(true), 4);
  assert.equal(sliderGroupSize(false), 2);
});

test('chunkCompleteSlides descarta grupos incompletos (ej. 9 productos)', () => {
  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  const desktopSlides = chunkCompleteSlides(nine, 4);
  assert.deepEqual(desktopSlides, [
    [1, 2, 3, 4],
    [5, 6, 7, 8],
  ]);

  const mobileSlides = chunkCompleteSlides(nine, 2);
  assert.deepEqual(mobileSlides, [
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
  ]);
});

test('planCollectionSlides: muestra todos si caben, evita slides de 1–2 y respeta el tope de 5', () => {
  const plan = (n: number, size: number, total?: number) => {
    const items = Array.from({ length: n }, (_, i) => i + 1);
    const r = planCollectionSlides(items, size, 5, total);
    return { rows: r.slides.map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))), more: r.hasMore };
  };
  // Caben en un solo slide: se muestran todos (3 productos → los 3 en el primer slide), sin «Ver más».
  assert.deepEqual(plan(1, 4), { rows: [[1]], more: false });
  assert.deepEqual(plan(3, 4), { rows: [[1, 2, 3]], more: false });
  assert.deepEqual(plan(4, 4), { rows: [[1, 2, 3, 4]], more: false });
  // Varios slides completos: todos, sin «Ver más».
  assert.deepEqual(plan(8, 4), { rows: [[1, 2, 3, 4], [5, 6, 7, 8]], more: false });
  assert.deepEqual(plan(7, 4), { rows: [[1, 2, 3, 4], [5, 6, 7]], more: false });
  // Último slide de 1 o 2 → no se muestra; solo queda el enlace de la cabecera.
  assert.deepEqual(plan(5, 4), { rows: [[1, 2, 3, 4]], more: true });
  assert.deepEqual(plan(6, 4), { rows: [[1, 2, 3, 4]], more: true });
  assert.deepEqual(plan(10, 4), { rows: [[1, 2, 3, 4], [5, 6, 7, 8]], more: true });
  // Móvil (2 por slide): se muestran todos.
  assert.deepEqual(plan(3, 2), { rows: [[1, 2], [3]], more: false });
  assert.deepEqual(plan(4, 2), { rows: [[1, 2], [3, 4]], more: false });
  // Más de 5 slides: el último espacio es la tarjeta «Ver más».
  const big = plan(40, 4);
  assert.equal(big.rows.length, 5);
  assert.deepEqual(big.rows[4], [17, 18, 19, 'MORE']);
  assert.equal(big.more, true);
  assert.deepEqual(plan(0, 4), { rows: [], more: false });
  // La lista recibida puede ser parcial pero el total es mayor.
  assert.equal(plan(4, 4, 12).more, true);
});

test('nearestSlideIndex encuentra el slide más cercano aun con separación (gap) entre slides', () => {
  const offsets = [0, 416, 832];
  assert.equal(nearestSlideIndex(0, offsets), 0);
  assert.equal(nearestSlideIndex(200, offsets), 0);
  assert.equal(nearestSlideIndex(220, offsets), 1);
  assert.equal(nearestSlideIndex(416, offsets), 1);
  assert.equal(nearestSlideIndex(650, offsets), 2);
  assert.equal(nearestSlideIndex(832, offsets), 2);
  assert.equal(nearestSlideIndex(100, []), 0);
});

test('clampSlideIndex acota o envuelve índices de slides', () => {
  assert.equal(clampSlideIndex(-1, 4, false), 0);
  assert.equal(clampSlideIndex(6, 4, false), 3);
  assert.equal(clampSlideIndex(-1, 4, true), 3);
  assert.equal(clampSlideIndex(4, 4, true), 0);
  assert.equal(clampSlideIndex(2, 0, true), 0);
});

test('scrollLeftForSlide y createCarouselController manejan navegación, scroll y reset', () => {
  assert.equal(scrollLeftForSlide([0, 320, 640], 1, 300), 320);
  assert.equal(scrollLeftForSlide([0], 2, 300), 600);

  let currentIndex = 0;
  const scrolled: Array<{ left: number; behavior: string }> = [];
  const fakeSlides = [{ offsetLeft: 0 }, { offsetLeft: 340 }, { offsetLeft: 680 }];
  const fakeTrack = {
    clientWidth: 320,
    scrollLeft: 0,
    querySelectorAll: () => fakeSlides,
    scrollTo: (opts: { left: number; behavior: string }) => {
      scrolled.push(opts);
      fakeTrack.scrollLeft = opts.left;
    },
  } as unknown as HTMLElement;

  const ctrl = createCarouselController({
    slideSelector: '.slide',
    wrap: true,
    getTotal: () => 3,
    getIndex: () => currentIndex,
    setIndex: (idx) => {
      currentIndex = idx;
    },
  });

  ctrl.attach(fakeTrack);
  ctrl.goTo(-1); // wrap -> 2
  assert.equal(currentIndex, 2);
  assert.deepEqual(scrolled.at(-1), { left: 680, behavior: 'smooth' });

  // Durante lock tras goTo, onScroll no retrocede hasta llegar al destino
  fakeTrack.scrollLeft = 200;
  ctrl.onScroll();
  assert.equal(currentIndex, 2);

  // Al terminar scroll cerca del slide 1, sincroniza índice 1
  fakeTrack.scrollLeft = 340;
  ctrl.onScrollEnd();
  assert.equal(currentIndex, 1);

  ctrl.reset();
  assert.equal(currentIndex, 0);
  assert.equal(fakeTrack.scrollLeft, 0);
  ctrl.destroy();
});
