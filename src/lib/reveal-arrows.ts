/**
 * Flechas de slider en móvil: ocultas hasta que la persona interactúa (toca, desliza o usa el teclado)
 * y se vuelven a ocultar solas. La CSS (global.css) solo las oculta en pantallas táctiles/estrechas.
 * Uso: <div use:revealArrows> … botones .nav-btn / .pager-arrow … </div>
 */
export const REVEAL_MS = 2600;
const EVENTS = ['pointerdown', 'touchstart', 'scroll', 'focusin', 'keydown'] as const;

export function revealArrows(node: HTMLElement, ms: number = REVEAL_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  node.setAttribute('data-arrows', 'off');
  const show = () => {
    node.setAttribute('data-arrows', 'on');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => node.setAttribute('data-arrows', 'off'), ms);
  };
  // capture: el evento «scroll» no sube por el árbol, así se detecta el desliz del carrusel interno.
  for (const e of EVENTS) node.addEventListener(e, show, { passive: true, capture: true });
  return {
    destroy() {
      if (timer) clearTimeout(timer);
      for (const e of EVENTS) node.removeEventListener(e, show, { capture: true });
    },
  };
}
