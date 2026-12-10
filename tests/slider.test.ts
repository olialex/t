import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLIDER_DESKTOP_BREAKPOINT,
  SLIDER_DESKTOP_SIZE,
  SLIDER_MAX_SLIDES,
  SLIDER_MOBILE_SIZE,
  buildCollectionSlides,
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

test('buildCollectionSlides muestra completos en pares, oculta últimos 2 en impares y respeta tope de 5 slides', () => {
  // N par dentro del tope -> sin «Ver más»
  const two = [1, 2];
  assert.deepEqual(
    buildCollectionSlides(two, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2]],
  );
  assert.deepEqual(
    buildCollectionSlides(two, 2).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2]],
  );

  const four = [1, 2, 3, 4];
  assert.deepEqual(
    buildCollectionSlides(four, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2, 3, 4]],
  );
  assert.deepEqual(
    buildCollectionSlides(four, 2).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2], [3, 4]],
  );

  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(
    buildCollectionSlides(eight, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2, 3, 4], [5, 6, 7, 8]],
  );

  // N = 1 -> muestra ese producto sin «Ver más»
  assert.deepEqual(
    buildCollectionSlides([1], 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1]],
  );

  // N impar (>= 3) -> oculta los últimos 2 productos y añade «Ver más»
  const three = [1, 2, 3];
  assert.deepEqual(
    buildCollectionSlides(three, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 'MORE']],
  );
  assert.deepEqual(
    buildCollectionSlides(three, 2).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 'MORE']],
  );

  const five = [1, 2, 3, 4, 5];
  assert.deepEqual(
    buildCollectionSlides(five, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2, 3, 'MORE']],
  );
  assert.deepEqual(
    buildCollectionSlides(five, 2).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2], [3, 'MORE']],
  );

  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  assert.deepEqual(
    buildCollectionSlides(nine, 4).map((row) => row.map((c) => (c.kind === 'more' ? 'MORE' : c.product))),
    [[1, 2, 3, 4], [5, 6, 7, 'MORE']],
  );

  // Tope de 5 slides: 30 productos -> máx. 5 slides (19 + MORE en escritorio, 9 + MORE en móvil)
  const thirty = Array.from({ length: 30 }, (_, i) => i + 1);
  const desktopCap = buildCollectionSlides(thirty, 4, 5);
  assert.equal(desktopCap.length, 5);
  assert.equal(desktopCap[4]![3]!.kind, 'more');
  assert.equal(desktopCap.flat().filter((c) => c.kind === 'product').length, 19);

  // Incluso con array recortado a 20 pero totalCount=21 -> muestra «Ver más» en slot 20
  const twentyTrimmed = Array.from({ length: 20 }, (_, i) => i + 1);
  const overflowWithTotal = buildCollectionSlides(twentyTrimmed, 4, 5, 21);
  assert.equal(overflowWithTotal.length, 5);
  assert.equal(overflowWithTotal[4]![3]!.kind, 'more');
  assert.equal(overflowWithTotal.flat().filter((c) => c.kind === 'product').length, 19);

  const mobileCap = buildCollectionSlides(thirty, 2, 5);
  assert.equal(mobileCap.length, 5);
  assert.equal(mobileCap[4]![1]!.kind, 'more');
  assert.equal(mobileCap.flat().filter((c) => c.kind === 'product').length, 9);

  // Vacío -> sin slides
  assert.deepEqual(buildCollectionSlides([], 4), []);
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
