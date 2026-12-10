import type {
  Cta, HeroConfig, HeroSlide, HeroSlideStyle, HeroSlideTone, Img, ThemeConfig,
} from '../types.ts';
import {
  accessibleAccent, cleanHex, contrastRatio, ensureContrast, normalizeBgTone, normalizePreset,
  paletteFor, readableOn,
} from './theme.ts';
import { isExternalHref, type StoreUrls } from './urls.ts';

export const HERO_MAX_SLIDES = 5;
export const HERO_AUTOPLAY_MS = 5200;

export const HERO_SLIDE_STYLES: { id: HeroSlideStyle; label: string; hint: string }[] = [
  { id: 'split', label: 'Texto + imagen (Split)', hint: 'Texto a la izquierda e imagen destacada a la derecha en escritorio' },
  { id: 'editorial', label: 'Editorial inmersivo', hint: 'Imagen de fondo con contraste tipográfico y foco a la derecha' },
];

export const HERO_SLIDE_TONES: { id: HeroSlideTone; label: string }[] = [
  { id: 'auto', label: 'Automático' },
  { id: 'accent', label: 'Color marca' },
  { id: 'secondary', label: 'Secundario' },
  { id: 'dark', label: 'Oscuro' },
  { id: 'light', label: 'Claro' },
];

export function normalizeHeroStyle(raw: unknown): HeroSlideStyle {
  return raw === 'split' ? 'split' : 'editorial';
}

export function normalizeHeroTone(raw: unknown): HeroSlideTone {
  return raw === 'accent' || raw === 'secondary' || raw === 'dark' || raw === 'light' ? raw : 'auto';
}

function cleanImg(img: Img | undefined, fallback: Img): Img {
  if (img && typeof img.src === 'string' && img.src.trim()) {
    return { src: img.src.trim(), alt: typeof img.alt === 'string' ? img.alt : '' };
  }
  return { src: fallback.src, alt: fallback.alt };
}

function cleanCta(cta: Cta | undefined, fallback: Cta): Cta {
  if (cta && typeof cta.label === 'string' && typeof cta.href === 'string') {
    return { label: cta.label, href: cta.href };
  }
  return { ...fallback };
}

function cleanOptionalCta(cta: Cta | undefined): Cta | undefined {
  if (!cta || typeof cta.label !== 'string' || !cta.label.trim()) return undefined;
  return { label: cta.label.trim(), href: (cta.href ?? '/catalogo').trim() || '/catalogo' };
}

export function slideFromRootHero(hero: HeroConfig, id = 'slide-1'): HeroSlide {
  const slide: HeroSlide = {
    id,
    style: normalizeHeroStyle(hero.layout),
    tone: 'auto',
    title: typeof hero.title === 'string' ? hero.title : '',
    image: cleanImg(hero.image, { src: '/demo-assets/hero.svg', alt: '' }),
    primaryCta: cleanCta(hero.primaryCta, { label: 'Ver catálogo', href: '/catalogo' }),
  };
  if (typeof hero.badge === 'string' && hero.badge.trim()) slide.badge = hero.badge.trim();
  if (typeof hero.subtitle === 'string' && hero.subtitle.trim()) slide.subtitle = hero.subtitle;
  if (typeof hero.description === 'string' && hero.description.trim()) slide.description = hero.description;
  if (hero.mobileImage?.src?.trim()) slide.mobileImage = cleanImg(hero.mobileImage, slide.image);
  if (typeof hero.mobileHref === 'string' && hero.mobileHref.trim()) slide.mobileHref = hero.mobileHref.trim();
  const sec = cleanOptionalCta(hero.secondaryCta);
  if (sec) slide.secondaryCta = sec;
  return slide;
}

export function normalizeHeroSlide(raw: Partial<HeroSlide>, fallback: HeroSlide, index: number): HeroSlide {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `slide-${index + 1}`;
  const slide: HeroSlide = {
    id,
    style: raw.style ? normalizeHeroStyle(raw.style) : fallback.style,
    tone: normalizeHeroTone(raw.tone ?? fallback.tone),
    title: typeof raw.title === 'string' ? raw.title : fallback.title,
    image: cleanImg(raw.image, fallback.image),
    primaryCta: cleanCta(raw.primaryCta, fallback.primaryCta),
  };
  const customBg = cleanHex(raw.bgColor);
  if (customBg) slide.bgColor = customBg;
  if (typeof raw.badge === 'string' && raw.badge.trim()) slide.badge = raw.badge.trim();
  if (typeof raw.subtitle === 'string' && raw.subtitle.trim()) slide.subtitle = raw.subtitle;
  if (typeof raw.description === 'string' && raw.description.trim()) slide.description = raw.description;
  if (raw.mobileImage?.src?.trim()) slide.mobileImage = cleanImg(raw.mobileImage, slide.image);
  if (typeof raw.mobileHref === 'string' && raw.mobileHref.trim()) slide.mobileHref = raw.mobileHref.trim();
  const sec = cleanOptionalCta(raw.secondaryCta);
  if (sec) slide.secondaryCta = sec;
  return slide;
}

/**
 * Resuelve entre 1 y 5 slides del hero.
 * Si no existen slides configurados, crea 1 slide automáticamente a partir de los campos base de `hero`.
 */
export function resolveHeroSlides(hero: HeroConfig): HeroSlide[] {
  const root = slideFromRootHero(hero, 'slide-1');
  if (!Array.isArray(hero.slides) || hero.slides.length === 0) return [root];
  return hero.slides
    .slice(0, HERO_MAX_SLIDES)
    .map((s, i) => normalizeHeroSlide(s ?? {}, i === 0 ? root : { ...root, id: `slide-${i + 1}` }, i));
}

/**
 * Sincroniza `hero.slides` (máx. 5) y refleja el primer slide en las propiedades raíz
 * para compatibilidad con SEO, vista previa y tests heredados.
 */
export function syncHeroRootFromSlides(hero: HeroConfig, nextSlides: HeroSlide[]): HeroConfig {
  const capped = nextSlides.slice(0, HERO_MAX_SLIDES).map((s, i) => ({
    ...s,
    id: s.id?.trim() || `slide-${i + 1}`,
    style: normalizeHeroStyle(s.style),
    tone: normalizeHeroTone(s.tone),
  }));
  const first = capped[0] ?? slideFromRootHero(hero, 'slide-1');
  const out: HeroConfig = {
    ...hero,
    layout: first.style === 'split' ? 'split' : 'image',
    badge: first.badge ?? '',
    title: first.title,
    subtitle: first.subtitle ?? '',
    image: first.image,
    primaryCta: first.primaryCta,
    slides: capped.length ? capped : [first],
  };
  if (first.description !== undefined) out.description = first.description;
  else delete out.description;
  if (first.mobileImage !== undefined) out.mobileImage = first.mobileImage;
  else delete out.mobileImage;
  if (first.mobileHref !== undefined) out.mobileHref = first.mobileHref;
  else delete out.mobileHref;
  if (first.secondaryCta?.label?.trim()) out.secondaryCta = first.secondaryCta;
  else delete out.secondaryCta;
  return out;
}

export const HERO_SWIPE_THRESHOLD = 32;

/** Resuelve dirección horizontal de gesto táctil/arrastre (`1` = siguiente, `-1` = anterior, `0` = sin cambio). */
export function resolveSwipeDirection(
  dx: number,
  dy: number,
  threshold = HERO_SWIPE_THRESHOLD,
): -1 | 0 | 1 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** Índice circular infinito para el slider del hero. */
export function nextHeroIndex(current: number, total: number, delta = 1): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const count = Math.floor(total);
  const cur = Number.isFinite(current) ? Math.trunc(current) : 0;
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 1;
  return (((cur + step) % count) + count) % count;
}

export interface ResolvedHeroAction {
  visible: boolean;
  label: string;
  href: string;
  external: boolean;
}

export interface ResolvedHeroSlideTargets {
  primary: ResolvedHeroAction;
  secondary: ResolvedHeroAction;
  mobileHref: string;
  mobileExternal: boolean;
  mobileImageSrc: string;
  mobileImageAlt: string;
  mobileAriaLabel: string;
}

function stripHighlight(text: string): string {
  return text.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

export function resolveSlideTargets(slide: HeroSlide, urls: StoreUrls): ResolvedHeroSlideTargets {
  const primaryLabel = (slide.primaryCta?.label ?? '').trim();
  const primaryRaw = (slide.primaryCta?.href ?? '').trim() || '/catalogo';
  const primaryHref = urls.resolve(primaryRaw);
  const primaryExternal = isExternalHref(primaryHref);

  const secLabel = (slide.secondaryCta?.label ?? '').trim();
  const secRaw = (slide.secondaryCta?.href ?? '').trim();
  const secondaryHref = secLabel && secRaw ? urls.resolve(secRaw) : '';

  const mobileRaw = (slide.mobileHref ?? '').trim() || primaryRaw;
  const mobileHref = urls.resolve(mobileRaw);
  const mobileExternal = isExternalHref(mobileHref);

  const mobileImg = slide.mobileImage?.src?.trim() ? slide.mobileImage : slide.image;
  const cleanTitle = stripHighlight(slide.title);
  const mobileAriaLabel = cleanTitle
    ? (primaryLabel ? `${cleanTitle} — ${primaryLabel}` : cleanTitle)
    : (primaryLabel || 'Ver promoción');

  return {
    primary: {
      visible: primaryLabel.length > 0,
      label: primaryLabel,
      href: primaryHref,
      external: primaryExternal,
    },
    secondary: {
      visible: secLabel.length > 0 && secondaryHref.length > 0,
      label: secLabel,
      href: secondaryHref,
      external: secondaryHref ? isExternalHref(secondaryHref) : false,
    },
    mobileHref,
    mobileExternal,
    mobileImageSrc: mobileImg.src,
    mobileImageAlt: mobileImg.alt || cleanTitle || primaryLabel || 'Promoción destacada',
    mobileAriaLabel,
  };
}

function hexMix(a: string, b: string, amountOfB: number): string {
  const parse = (h: string): [number, number, number] => {
    const n = parseInt(h.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const part = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${part(r1 + (r2 - r1) * amountOfB)}${part(g1 + (g2 - g1) * amountOfB)}${part(b1 + (b2 - b1) * amountOfB)}`.toUpperCase();
}

export interface SlideVisualVars {
  '--slide-bg': string;
  '--slide-bg-end': string;
  '--slide-fg': string;
  '--slide-muted': string;
  '--slide-line': string;
  '--slide-badge-bg': string;
  '--slide-badge-fg': string;
  '--slide-accent-text': string;
  '--slide-btn-bg': string;
  '--slide-btn-fg': string;
  '--slide-sec-bg': string;
  '--slide-sec-fg': string;
  '--slide-sec-border': string;
}

/**
 * Calcula variables CSS con contraste AA (>= 4.5:1) para que cada slide tenga su propio estilo visual.
 */
export function slideVisualVars(slide: HeroSlide, theme: ThemeConfig): SlideVisualVars {
  const preset = normalizePreset(theme.preset);
  const palette = paletteFor(preset, normalizeBgTone(theme.bgTone));
  const brandAccent = accessibleAccent(cleanHex(theme.accent) ?? '#2F6F5E');
  const secondaryRaw = cleanHex(theme.secondaryColor);
  const secondaryAccent = secondaryRaw ? accessibleAccent(secondaryRaw) : brandAccent;

  const customBg = cleanHex(slide.bgColor);
  const tone = normalizeHeroTone(slide.tone);

  let bg = palette.surface;
  let bgEnd = hexMix(brandAccent, palette.surface, 0.86);

  if (customBg) {
    bg = customBg;
    bgEnd = hexMix(customBg, readableOn(customBg) === '#FFFFFF' ? '#000000' : '#FFFFFF', 0.14);
  } else if (tone === 'accent') {
    bg = accessibleAccent(hexMix(brandAccent, palette.scheme === 'dark' ? '#0B0D12' : '#000000', palette.scheme === 'dark' ? 0.25 : 0.06));
    bgEnd = accessibleAccent(hexMix(bg, '#000000', 0.2));
  } else if (tone === 'secondary') {
    bg = accessibleAccent(hexMix(secondaryAccent, palette.scheme === 'dark' ? '#0B0D12' : '#000000', palette.scheme === 'dark' ? 0.28 : 0.08));
    bgEnd = accessibleAccent(hexMix(bg, '#000000', 0.2));
  } else if (tone === 'dark') {
    bg = '#11141B';
    bgEnd = '#1C2230';
  } else if (tone === 'light') {
    bg = '#F6F7FA';
    bgEnd = hexMix(brandAccent, '#FFFFFF', 0.88);
  } else if (slide.style === 'editorial') {
    bg = '#101319';
    bgEnd = '#191E28';
  }

  const fg = readableOn(bg);
  const isDarkBg = fg === '#FFFFFF';
  const mutedCandidate = ensureContrast(hexMix(fg, bg, 0.18), bg, 4.5);
  const muted = contrastRatio(mutedCandidate, bg) >= 4.5 ? mutedCandidate : fg;
  const line = hexMix(bg, fg, 0.16);

  // Botón principal dentro del slide: si el fondo ya es muy parecido al acento de marca, usa alto contraste invertido.
  const accentBtnContrast = contrastRatio(brandAccent, bg);
  const useBrandBtn = accentBtnContrast >= 2.2;
  const btnBg = useBrandBtn ? brandAccent : fg;
  const btnFg = readableOn(btnBg);

  const badgeBg = isDarkBg ? hexMix(bg, '#000000', 0.28) : hexMix(brandAccent, '#FFFFFF', 0.86);
  const badgeCandidate = ensureContrast(isDarkBg ? '#FFFFFF' : brandAccent, badgeBg, 4.5);
  const badgeFg = contrastRatio(badgeCandidate, badgeBg) >= 4.5 ? badgeCandidate : readableOn(badgeBg);

  const accentCandidate = ensureContrast(
    isDarkBg ? hexMix(brandAccent, '#FFFFFF', 0.45) : brandAccent,
    bg,
    4.5,
  );
  const accentText = contrastRatio(accentCandidate, bg) >= 4.5 ? accentCandidate : fg;

  const secBg = isDarkBg ? hexMix(bg, '#FFFFFF', 0.1) : '#FFFFFF';
  const secFg = readableOn(secBg);
  const secBorder = hexMix(bg, fg, 0.26);

  return {
    '--slide-bg': bg,
    '--slide-bg-end': bgEnd,
    '--slide-fg': fg,
    '--slide-muted': muted,
    '--slide-line': line,
    '--slide-badge-bg': badgeBg,
    '--slide-badge-fg': badgeFg,
    '--slide-accent-text': accentText,
    '--slide-btn-bg': btnBg,
    '--slide-btn-fg': btnFg,
    '--slide-sec-bg': secBg,
    '--slide-sec-fg': secFg,
    '--slide-sec-border': secBorder,
  };
}
