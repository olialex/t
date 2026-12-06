/**
 * Lógica pura para ocultar el header al hacer scroll hacia abajo
 * y mostrarlo al desplazarse hacia arriba o volver al inicio.
 */

export interface HeaderScrollState {
  hidden: boolean;
  lastY: number;
  downAccum: number;
  upAccum: number;
}

export interface HeaderScrollOptions {
  topThreshold?: number;
  hideDelta?: number;
  showDelta?: number;
}

export function createHeaderScrollState(initialY = 0): HeaderScrollState {
  return {
    hidden: false,
    lastY: Math.max(0, Number.isFinite(initialY) ? initialY : 0),
    downAccum: 0,
    upAccum: 0,
  };
}

export function stepHeaderScroll(
  state: HeaderScrollState,
  rawY: number,
  options: HeaderScrollOptions = {},
): HeaderScrollState {
  const topThreshold = options.topThreshold ?? 64;
  const hideDelta = options.hideDelta ?? 12;
  const showDelta = options.showDelta ?? 8;
  const y = Math.max(0, Number.isFinite(rawY) ? rawY : 0);
  const dy = y - state.lastY;

  if (y <= topThreshold) {
    return { hidden: false, lastY: y, downAccum: 0, upAccum: 0 };
  }

  if (dy > 0) {
    const downAccum = state.downAccum + dy;
    const hidden = state.hidden || downAccum >= hideDelta;
    return { hidden, lastY: y, downAccum: hidden ? 0 : downAccum, upAccum: 0 };
  }

  if (dy < 0) {
    const upAccum = state.upAccum + Math.abs(dy);
    const hidden = state.hidden ? upAccum < showDelta : false;
    return { hidden, lastY: y, downAccum: 0, upAccum: hidden ? upAccum : 0 };
  }

  return state;
}
