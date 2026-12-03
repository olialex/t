/**
 * Aviso de «aquí se desliza»: de vez en cuando, con el carrusel a la vista y tras unos segundos,
 * se mueve solo un poco a la derecha (ease-in-out), rebota y vuelve al inicio.
 * Se cancela si la persona toca o desliza, y no corre con «reducir movimiento».
 */

export interface NudgeOptions {
  /** Espera (ms) desde que el carrusel está a la vista. */
  delay?: number;
  /** Probabilidad de que se active cada vez (0–1): así no es pesado. */
  chance?: number;
  /** Máximo de veces por visita a la página (por carrusel). */
  maxTimes?: number;
  /** Distancia en px. */
  distance?: number;
  /** Duración total en ms. */
  duration?: number;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/**
 * Desplazamiento (0..distance, con un pequeño rebote) para t en 0..1.
 * 0–0.45: va con ease-in-out · 0.45–0.6: rebota un poco más allá y vuelve · 0.6–1: regresa al inicio.
 */
export function nudgeOffset(t: number, distance: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (x <= 0.45) return distance * easeInOut(x / 0.45);
  if (x <= 0.6) {
    const k = (x - 0.45) / 0.15; // 0..1
    return distance * (1 - 0.12 * Math.sin(k * Math.PI));
  }
  return distance * (1 - easeInOut((x - 0.6) / 0.4));
}

export function nudgeOnView(node: HTMLElement, options: NudgeOptions = {}) {
  const { delay = 2500, chance = 0.7, maxTimes = 2, distance = 44, duration = 1300 } = options;
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return {};
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return {};

  let timer: ReturnType<typeof setTimeout> | undefined;
  let raf = 0;
  let times = 0;
  let interacted = false;

  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
  const touch = () => {
    interacted = true;
    stop();
  };

  function run() {
    const max = node.scrollWidth - node.clientWidth;
    // Solo en móvil/carrusel real: hay algo que ver, está al inicio y no se tocó.
    if (interacted || max < 16 || node.scrollLeft > 2) return;
    if (Math.random() > chance) return;
    times++;
    const d = Math.min(distance, max);
    const prev = node.style.scrollSnapType;
    node.style.scrollSnapType = 'none';
    const t0 = performance.now();
    const step = (now: number) => {
      const t = (now - t0) / duration;
      if (t >= 1 || interacted) {
        node.scrollLeft = interacted ? node.scrollLeft : 0;
        node.style.scrollSnapType = prev;
        return;
      }
      node.scrollLeft = nudgeOffset(t, d);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6);
      clearTimeout(timer);
      if (visible && times < maxTimes && !interacted) timer = setTimeout(run, delay);
    },
    { threshold: [0, 0.6, 1] },
  );
  io.observe(node);
  for (const ev of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) node.addEventListener(ev, touch, { passive: true });

  return {
    destroy() {
      stop();
      io.disconnect();
      for (const ev of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) node.removeEventListener(ev, touch);
    },
  };
}
