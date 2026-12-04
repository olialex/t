import type { CardStyle, FontKind, ThemeConfig, ThemePreset } from '../types.ts';

export const CARD_STYLES: { id: CardStyle; label: string; hint: string }[] = [
  { id: 'classic', label: 'Clásica', hint: 'Foto arriba, textos y botón debajo' },
  { id: 'boxed', label: 'Tarjeta', hint: 'Con borde, precio y botón redondo' },
  { id: 'overlay', label: 'Editorial', hint: 'Textos sobre la foto' },
];
/** Si la configuración es vieja o tiene un valor raro, se usa la clásica. */
export const cardStyleOf = (theme: Pick<ThemeConfig, 'cardStyle'>): CardStyle =>
  CARD_STYLES.some((c) => c.id === theme.cardStyle) ? (theme.cardStyle as CardStyle) : 'classic';

// ---------- Color: utilidades ----------

const HEX = /^#?([0-9a-f]{6})$/i;

export function isHex(value: string): boolean {
  return HEX.test(String(value).trim());
}

function toRgb(hex: string): [number, number, number] {
  const m = HEX.exec(hex.trim());
  const n = parseInt(m ? m[1]! : '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  const part = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/** Luminancia relativa (fórmula WCAG). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste entre dos colores: 1 (igual) a 21 (blanco/negro). WCAG AA pide 4.5 para texto. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto blanco o casi negro, el que mejor se lea sobre el color dado. */
export function readableOn(hex: string): string {
  return contrastRatio(hex, '#FFFFFF') >= contrastRatio(hex, '#111111') ? '#FFFFFF' : '#111111';
}

function mix(a: string, b: string, amountOfB: number): string {
  const ra = toRgb(a);
  const rb = toRgb(b);
  return toHex([
    ra[0] + (rb[0] - ra[0]) * amountOfB,
    ra[1] + (rb[1] - ra[1]) * amountOfB,
    ra[2] + (rb[2] - ra[2]) * amountOfB,
  ]);
}

/**
 * Acerca el color hacia negro (o blanco en modo oscuro) hasta cumplir el contraste mínimo
 * contra el fondo. Sirve para usar el acento como TEXTO (precios, enlaces) sin perder legibilidad.
 */
export function ensureContrast(color: string, background: string, min = 4.5): string {
  const target = luminance(background) > 0.5 ? '#000000' : '#FFFFFF';
  let current = color;
  for (let step = 0; step < 20 && contrastRatio(current, background) < min; step += 1) {
    current = mix(current, target, 0.1);
  }
  return current;
}

// ---------- Presets ----------

interface Palette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  line: string;
  scheme: 'light' | 'dark';
}

export const PALETTES: Record<ThemePreset, Palette> = {
  minimal: { bg: '#FFFFFF', surface: '#F7F7F5', text: '#14141A', muted: '#5B5B66', line: '#E6E6E1', scheme: 'light' },
  warm: { bg: '#FBF8F3', surface: '#F3EDE3', text: '#2A2118', muted: '#6B5E50', line: '#E4DACB', scheme: 'light' },
  night: { bg: '#101114', surface: '#181A1F', text: '#F3F3F5', muted: '#A4A6AF', line: '#2A2D34', scheme: 'dark' },
};

export const FONT_STACKS: Record<FontKind, string> = {
  sans: `"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`,
  serif: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`,
  rounded: `ui-rounded, "SF Pro Rounded", "Nunito", "Quicksand", system-ui, sans-serif`,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Algunos acentos "medios" (rosa, naranja) no alcanzan contraste 4.5 ni con texto blanco ni negro.
 * En ese caso se oscurece un poco el acento para que el texto de los botones siempre se lea.
 */
export function accessibleAccent(hex: string, min = 4.5): string {
  if (contrastRatio(hex, readableOn(hex)) >= min) return hex;
  let current = hex;
  for (let step = 0; step < 20 && contrastRatio(current, '#FFFFFF') < min; step += 1) {
    current = mix(current, '#000000', 0.06);
  }
  return current;
}

const FALLBACK_ACCENT = '#2F6F5E';

/** Variables CSS que se ponen en <html style="..."> según lo que el comerciante configuró. */
export function buildThemeVars(theme: ThemeConfig): Record<string, string> {
  const palette = PALETTES[theme.preset] ?? PALETTES.minimal;
  const requested = isHex(theme.accent) ? `#${theme.accent.replace('#', '').toUpperCase()}` : FALLBACK_ACCENT;
  const accent = accessibleAccent(requested);
  const radius = clamp(Number.isFinite(theme.radius) ? theme.radius : 12, 0, 28);

  const accentHover = mix(accent, palette.scheme === 'light' ? '#000000' : '#FFFFFF', 0.12);
  const accentSoft = mix(accent, palette.bg, 0.88);
  // El acento también se usa como TEXTO sobre el fondo, la superficie y el tono suave (chips, badges).
  // Se oscurece (o aclara en modo noche) hasta cumplir contraste AA sobre los tres.
  let accentInk = accent;
  for (let i = 0; i < 3; i += 1) {
    for (const surface of [palette.bg, palette.surface, accentSoft]) accentInk = ensureContrast(accentInk, surface);
  }

  const baseStack = FONT_STACKS[theme.font] ?? FONT_STACKS.sans;
  const display = theme.googleFont && /^[\w\s-]{2,40}$/.test(theme.googleFont)
    ? `"${theme.googleFont.trim()}", ${baseStack}`
    : baseStack;

  return {
    '--bg': palette.bg,
    '--surface': palette.surface,
    '--text': palette.text,
    '--muted': palette.muted,
    '--line': palette.line,
    '--accent': accent,
    '--accent-hover': accentHover,
    '--accent-ink': accentInk,
    '--accent-soft': accentSoft,
    '--danger': palette.scheme === 'light' ? '#B3261E' : '#FF8A80',
    '--on-accent': readableOn(accent),
    '--radius': `${radius}px`,
    '--font': display,
    '--card-ratio': theme.cardRatio === '4 / 5' ? '4 / 5' : '1 / 1',
    'color-scheme': palette.scheme,
  };
}

export function themeStyle(theme: ThemeConfig): string {
  return Object.entries(buildThemeVars(theme))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
}

/** URL de Google Fonts, solo si el nombre es seguro. Si no, null (no se carga nada). */
export function googleFontHref(name?: string): string | null {
  if (!name || !/^[\w\s-]{2,40}$/.test(name)) return null;
  const family = name.trim().replace(/\s+/g, '+');
  return `https://fonts.googleapis.com/css2?family=${family}:wght@400;500;600;700&display=swap`;
}
