import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeaderScrollState, stepHeaderScroll } from '../src/lib/header-scroll.ts';

test('mantiene el header visible cerca del inicio o en rebote negativo', () => {
  let state = createHeaderScrollState(0);
  state = stepHeaderScroll(state, 40);
  assert.equal(state.hidden, false);

  state = stepHeaderScroll(state, -15);
  assert.equal(state.hidden, false);
  assert.equal(state.lastY, 0);
});

test('oculta el header al bajar tras superar el umbral y reaparece al subir', () => {
  let state = createHeaderScrollState(0);

  // Baja por encima del umbral (64 px) con desplazamiento acumulado >= 12 px
  state = stepHeaderScroll(state, 80);
  assert.equal(state.hidden, true);

  // Pequeña vibración hacia arriba (< 8 px) no lo parpadea
  state = stepHeaderScroll(state, 76);
  assert.equal(state.hidden, true);

  // Subida acumulada >= 8 px lo vuelve a mostrar
  state = stepHeaderScroll(state, 69);
  assert.equal(state.hidden, false);

  // Vuelve a bajar en pasos pequeños acumulados (5 + 8 = 13 px)
  state = stepHeaderScroll(state, 74);
  assert.equal(state.hidden, false);
  state = stepHeaderScroll(state, 82);
  assert.equal(state.hidden, true);

  // Al regresar cerca del inicio siempre se muestra
  state = stepHeaderScroll(state, 50);
  assert.equal(state.hidden, false);
});
