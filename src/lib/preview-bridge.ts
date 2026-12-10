import type { PlatformFont, StoreConfig } from '../types.ts';
import { buildThemeVars, cardStyleOf } from './theme.ts';
import { resolvePageFonts } from './fonts.ts';
import { splitHighlight } from './format.ts';
import { isExternalHref, makeUrls, safeCssBgUrl } from './urls.ts';
import { resolveAboutButtons, type ResolvedButton } from './about.ts';

/**
 * PUENTE DE VISTA PREVIA EN VIVO
 * El panel muestra la tienda en un <iframe> (/?preview=1) y le envía la configuración mientras
 * el comerciante escribe. Aquí se aplica al instante, sin recargar ni ir al servidor.
 *
 * La tienda marca lo editable con atributos:
 *   data-bind="hero.title"            -> texto (con *resaltado* si lleva data-rich)
 *   data-bind-src="hero.image"        -> src y alt de una imagen
 *   data-bind-href="hero.primaryCta.href"
 *   data-section="hero"               -> bloque de página (orden y visibilidad)
 */

export const PREVIEW_SOURCE = 'listo-preview';

export type PreviewMessage =
  | { source: typeof PREVIEW_SOURCE; type: 'config'; config: StoreConfig; icons?: Record<string, string>; fonts?: PlatformFont[] }
  | { source: typeof PREVIEW_SOURCE; type: 'focus'; section: string }
  | { source: typeof PREVIEW_SOURCE; type: 'hero-slide'; index: number }
  | { source: typeof PREVIEW_SOURCE; type: 'ready' };

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, key) => (cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[key] : undefined), obj);
}

function setRich(el: Element, text: string) {
  const doc = el.ownerDocument;
  el.textContent = '';
  for (const seg of splitHighlight(text)) {
    if (seg.highlight) {
      const span = doc.createElement('span');
      span.className = 'accent-text';
      span.textContent = seg.text;
      el.appendChild(span);
    } else {
      el.appendChild(doc.createTextNode(seg.text));
    }
  }
}

function syncPreviewFonts(doc: Document, config: StoreConfig, fonts?: PlatformFont[]) {
  const resolved = resolvePageFonts(config.theme, fonts ?? []);
  const head = doc.head;
  if (!head) return;

  const desiredLinks = new Set(resolved.stylesheets);
  head.querySelectorAll<HTMLLinkElement>('link[data-listo-preview-font]').forEach((link) => {
    if (!desiredLinks.has(link.href)) link.remove();
  });
  for (const href of resolved.stylesheets) {
    const exists = Array.from(head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).some((l) => l.getAttribute('href') === href);
    if (!exists) {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-listo-preview-font', '1');
      head.appendChild(link);
    }
  }

  let styleEl = head.querySelector<HTMLStyleElement>('#listo-preview-fontfaces');
  if (resolved.fontFacesCss) {
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = 'listo-preview-fontfaces';
      head.appendChild(styleEl);
    }
    if (styleEl.textContent !== resolved.fontFacesCss) {
      styleEl.textContent = resolved.fontFacesCss;
    }
  } else if (styleEl) {
    styleEl.remove();
  }
}

export function applyConfig(doc: Document, config: StoreConfig, icons?: Record<string, string>, fonts?: PlatformFont[]): void {
  // 1) Tema: variables CSS y fuentes dinámicas (máx. 2)
  syncPreviewFonts(doc, config, fonts);
  const root = doc.documentElement;
  for (const [key, value] of Object.entries(buildThemeVars(config.theme, fonts ?? []))) root.style.setProperty(key, value);

  // 2) Textos, imágenes y enlaces
  doc.querySelectorAll<HTMLElement>('[data-bind]').forEach((el) => {
    const value = getPath(config, el.dataset.bind!);
    const text = typeof value === 'string' ? value : '';
    if (el.hasAttribute('data-rich')) setRich(el, text);
    else if (el.textContent !== text) el.textContent = text;
    // Los elementos vacíos (p. ej. subtítulo sin texto) se ocultan si lo piden.
    if (el.hasAttribute('data-hide-empty')) el.hidden = text.trim() === '';
  });
  doc.querySelectorAll<HTMLImageElement>('[data-bind-src]').forEach((img) => {
    const v = getPath(config, img.dataset.bindSrc!) as { src?: string; alt?: string } | undefined;
    if (v?.src && img.getAttribute('src') !== v.src) img.setAttribute('src', v.src);
    if (v && typeof v.alt === 'string' && !img.hasAttribute('data-decorative')) img.setAttribute('alt', v.alt);
  });
  // Los enlaces de la configuración son relativos a la tienda ("/colecciones") o externos ("https://...").
  const urls = makeUrls(doc.documentElement.dataset.base ?? '');
  doc.querySelectorAll<HTMLElement>('[data-bind-href]').forEach((a) => {
    const v = getPath(config, a.dataset.bindHref!);
    if (typeof v === 'string') {
      const resolved = urls.resolve(v);
      a.setAttribute('href', resolved);
      if (isExternalHref(resolved)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      } else {
        a.removeAttribute('target');
        a.removeAttribute('rel');
      }
    }
  });
  doc.querySelectorAll<HTMLElement>('[data-bind-bg]').forEach((el) => {
    const v = getPath(config, el.dataset.bindBg!) as { src?: string } | undefined;
    const bg = safeCssBgUrl(v?.src);
    el.style.backgroundImage = bg ? `url("${bg}")` : '';
  });

  // 2b) Diseño de las cards (CSS lo lee de <html data-card>)
  doc.documentElement.dataset.card = cardStyleOf(config.theme);

  // 2c) Colecciones del inicio: en la vista previa el servidor dibuja todas y aquí se muestran las elegidas, en su orden
  doc.querySelectorAll<HTMLElement>('[data-shelf]').forEach((el) => {
    const id = el.dataset.shelf!;
    const picked = config.home?.collectionIds ?? [];
    const order = id === 'auto:news' ? (config.home?.news ? 0 : -1) : id === 'auto:offers' ? (config.home?.offers ? 1 : -1) : picked.indexOf(id) >= 0 ? 2 + picked.indexOf(id) : -1;
    el.style.display = order < 0 ? 'none' : '';
    el.style.order = String(order);
  });

  // 3) Variante del hero
  const hero = doc.querySelector('.hero');
  if (hero && config.hero?.layout) {
    hero.classList.remove('hero--image', 'hero--split');
    hero.classList.add(`hero--${config.hero.layout}`);
  }

  // 3a) Botones de «Sobre nosotros» (principal y secundario)
  const aboutSection = doc.querySelector<HTMLElement>('[data-section="about"]');
  if (aboutSection && config.about) {
    const aboutButtons = resolveAboutButtons(config.about, urls, aboutSection.dataset.whatsapp ?? '');
    const syncAboutBtn = (el: HTMLElement | null, btn: ResolvedButton) => {
      if (!el) return;
      el.hidden = !btn.visible;
      const labelEl = el.querySelector<HTMLElement>('[data-about-label]') ?? el;
      if (labelEl.textContent !== btn.label) labelEl.textContent = btn.label;
      el.setAttribute('href', btn.href);
      if (btn.external) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      } else {
        el.removeAttribute('target');
        el.removeAttribute('rel');
      }
    };
    syncAboutBtn(aboutSection.querySelector<HTMLElement>('[data-about-primary]'), aboutButtons.primary);
    syncAboutBtn(aboutSection.querySelector<HTMLElement>('[data-about-secondary]'), aboutButtons.secondary);
    const actions = aboutSection.querySelector<HTMLElement>('.about-actions');
    if (actions) actions.hidden = !aboutButtons.primary.visible && !aboutButtons.secondary.visible;
  }

  // 3b) Franja de categorías y Hero slider (islas de Svelte): se avisa por evento para actualizar al instante
  const win = doc.defaultView;
  if (win && typeof win.CustomEvent === 'function') {
    const detail = { visuals: config.categoryVisuals ?? {}, icons: icons ?? {} };
    (win as unknown as Record<string, unknown>).__listoCategoryVisuals = detail; // por si la isla aún no se montó
    win.dispatchEvent(new win.CustomEvent('listo:category-visuals', { detail }));

    const heroDetail = { hero: config.hero, theme: config.theme };
    (win as unknown as Record<string, unknown>).__listoHeroConfig = heroDetail;
    win.dispatchEvent(new win.CustomEvent('listo:hero-config', { detail: heroDetail }));
  }

  // 4) Banner activo o no
  const banner = doc.querySelector<HTMLElement>('[data-section="banner"]');
  if (banner) banner.hidden = !config.banner?.enabled;

  // 5) Orden y visibilidad de secciones (con CSS `order`)
  const main = doc.querySelector<HTMLElement>('main');
  if (main && Array.isArray(config.sections)) {
    main.style.display = 'flex';
    main.style.flexDirection = 'column';
    doc.querySelectorAll<HTMLElement>('main > [data-section]').forEach((section) => {
      const index = config.sections.indexOf(section.dataset.section as never);
      section.style.display = index === -1 || (section.dataset.section === 'banner' && !config.banner?.enabled) ? 'none' : '';
      section.style.order = String(index === -1 ? 99 : index);
    });
  }
}

/** Se llama en la tienda cuando la URL trae ?preview=1. Devuelve la función para desconectar. */
export function initPreviewBridge(win: Window): () => void {
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== win.location.origin || event.source !== win.parent) return;
    const msg = event.data as PreviewMessage;
    if (!msg || msg.source !== PREVIEW_SOURCE) return;
    if (msg.type === 'focus' && typeof msg.section === 'string') {
      // El panel abrió la configuración de una sección: se muestra esa parte de la tienda.
      const el = win.document.querySelector<HTMLElement>(`main > [data-section="${CSS.escape(msg.section)}"]`);
      el?.scrollIntoView({ behavior: win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (msg.type === 'hero-slide' && typeof msg.index === 'number') {
      win.dispatchEvent(new CustomEvent('listo:hero-slide', { detail: { index: msg.index } }));
      return;
    }
    if (msg.type !== 'config' || !msg.config) return;
    applyConfig(win.document, msg.config, msg.icons, msg.fonts);
  };
  win.addEventListener('message', onMessage);
  win.parent.postMessage({ source: PREVIEW_SOURCE, type: 'ready' } satisfies PreviewMessage, win.location.origin);
  return () => win.removeEventListener('message', onMessage);
}
