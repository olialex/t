import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLIDER_DESKTOP_BREAKPOINT,
  SLIDER_DESKTOP_SIZE,
  SLIDER_MAX_SLIDES,
  SLIDER_MOBILE_SIZE,
  chunkCompleteSlides,
  clampSlideIndex,
  nearestSlideIndex,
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

  // Escritorio (4 por slide): 2 slides completos (8 elementos), el 9.º se descarta
  const desktopSlides = chunkCompleteSlides(nine, 4);
  assert.deepEqual(desktopSlides, [
    [1, 2, 3, 4],
    [5, 6, 7, 8],
  ]);

  // Móvil (2 por slide): 4 slides completos (8 elementos), el 9.º se descarta
  const mobileSlides = chunkCompleteSlides(nine, 2);
  assert.deepEqual(mobileSlides, [
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
  ]);
});

test('chunkCompleteSlides respeta el máximo de 5 slides y descarta si no llena un grupo', () => {
  const many = Array.from({ length: 30 }, (_, i) => i + 1);

  const desktop = chunkCompleteSlides(many, 4, 5);
  assert.equal(desktop.length, 5);
  assert.equal(desktop.flat().length, 20);

  const mobile = chunkCompleteSlides(many, 2, 5);
  assert.equal(mobile.length, 5);
  assert.equal(mobile.flat().length, 10);

  // Menos elementos que el tamaño del grupo -> 0 slides de cards
  assert.deepEqual(chunkCompleteSlides([1, 2, 3], 4), []);
  assert.deepEqual(chunkCompleteSlides([1], 2), []);
});

test('nearestSlideIndex encuentra el slide más cercano aun con separación (gap) entre slides', () => {
  // Ancho 400 + gap 16 => offsets 0, 416, 832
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
