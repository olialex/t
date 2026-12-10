import type { BgTone, CardStyle, FontKind, PlatformFont, ThemeConfig, ThemePreset } from '../types.ts';
import { googleFontCssUrl, resolvePageFonts, SYSTEM_FONT_STACKS } from './fonts.ts';

export const CARD_STYLES: { id: CardStyle; label: string; hint: string }[] = [
  { id: 'classic', label: 'Clásica', hint: 'Limpia y vertical, con botón amplio debajo' },
  { id: 'boxed', label: 'Cards', hint: 'Enmarcada en tarjeta, precio y botón circular' },
];

/** Si la configuración es vieja o tiene un valor distinto ('overlay' u otro), cae en «classic». */
export const cardStyleOf = (theme: Pick<ThemeConfig, 'cardStyle'>): CardStyle =>
  theme.cardStyle === 'boxed' ? 'boxed' : 'classic';

export const THEME_PRESETS: { id: ThemePreset; label: string; hint: string }[] = [
  { id: 'light', label: 'Claro', hint: 'Superficies luminosas desde blanco puro hasta gris claro' },
  { id: 'dark', label: 'Oscuro', hint: 'Superficies oscuras desde negro profundo hasta gris carbón' },
];

export interface BgToneOption {
  id: BgTone;
  label: string;
  bg: string;
  surface: string;
  cardBg: string;
  text: string;
  muted: string;
  line: string;
  scheme: 'light' | 'dark';
}

export const BG_TONES: Record<ThemePreset, BgToneOption[]> = {
  light: [
    {
      id: 'pure',
      label: 'Blanco',
      bg: '#FFFFFF',
      surface: '#F6F6F8',
      cardBg: '#FFFFFF',
      text: '#111217',
      muted: '#575866',
      line: '#E4E5EA',
      scheme: 'light',
    },
    {
      id: 'soft',
      label: 'Gris suave',
      bg: '#F4F4F6',
      surface: '#EAEAEF',
      cardBg: '#FFFFFF',
      text: '#121318',
      muted: '#555664',
      line: '#DCDCE3',
      scheme: 'light',
    },
    {
      id: 'gray',
      label: 'Gris claro',
      bg: '#E6E7EC',
      surface: '#DBDCE3',
      cardBg: '#F4F5F8',
      text: '#111218',
      muted: '#474854',
      line: '#CACBD5',
      scheme: 'light',
    },
  ],
  dark: [
    {
      id: 'pure',
      label: 'Negro',
      bg: '#090A0D',
      surface: '#13151B',
      cardBg: '#161820',
      text: '#F5F6FA',
      muted: '#A1A4B3',
      line: '#242733',
      scheme: 'dark',
    },
    {
      id: 'soft',
      label: 'Carbón',
      bg: '#15171C',
      surface: '#1F222A',
      cardBg: '#232730',
      text: '#F4F5F8',
      muted: '#A4A7B6',
      line: '#2E323D',
      scheme: 'dark',
    },
    {
      id: 'gray',
      label: 'Gris oscuro',
      bg: '#22252D',
      surface: '#2D313B',
      cardBg: '#323642',
      text: '#F5F6F9',
      muted: '#B6B9C7',
      line: '#404554',
      scheme: 'dark',
    },
  ],
};

export function normalizePreset(raw: unknown): ThemePreset {
  return raw === 'dark' || raw === 'night' ? 'dark' : 'light';
}

export function normalizeBgTone(raw: unknown): BgTone {
  return raw === 'soft' || raw === 'gray' ? raw : 'pure';
}

export function paletteFor(preset: ThemePreset, bgTone: BgTone = 'pure'): BgToneOption {
  const list = BG_TONES[preset] ?? BG_TONES.light;
  return list.find((t) => t.id === bgTone) ?? list[0]!;
}

// ---------- Color: utilidades ----------

const HEX = /^#?([0-9a-f]{6})$/i;

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value.trim());
}

export function cleanHex(value: unknown): string | undefined {
  if (!isHex(value)) return undefined;
  return `#${value.replace('#', '').trim().toUpperCase()}`;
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
 * contra el fondo. Sirve para usar el acento o títulos personalizados sin perder legibilidad.
 */
export function ensureContrast(color: string, background: string, min = 4.5): string {
  const target = luminance(background) > 0.5 ? '#000000' : '#FFFFFF';
  let current = color;
  for (let step = 0; step < 24 && contrastRatio(current, background) < min; step += 1) {
    current = mix(current, target, 0.1);
  }
  return current;
}

export const PALETTES: Record<ThemePreset, BgToneOption> = {
  light: BG_TONES.light[0]!,
  dark: BG_TONES.dark[0]!,
};

export const FONT_STACKS: Record<FontKind, string> = SYSTEM_FONT_STACKS;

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
export function buildThemeVars(theme: ThemeConfig, platformFonts: PlatformFont[] = []): Record<string, string> {
  const preset = normalizePreset(theme.preset);
  const bgTone = normalizeBgTone(theme.bgTone);
  const palette = paletteFor(preset, bgTone);
  const requested = cleanHex(theme.accent) ?? FALLBACK_ACCENT;
  const accent = accessibleAccent(requested);
  const radius = clamp(Number.isFinite(theme.radius) ? theme.radius : 14, 0, 28);

  const accentHover = mix(accent, palette.scheme === 'light' ? '#000000' : '#FFFFFF', 0.12);
  const requestedSecondary = cleanHex(theme.secondaryColor);
  const secondary = requestedSecondary ? accessibleAccent(requestedSecondary) : accent;
  const accentSoft = mix(requestedSecondary ?? accent, palette.bg, 0.87);

  // El acento también se usa como TEXTO sobre el fondo, la superficie y el tono suave (chips, badges).
  let accentInk = accent;
  let secondaryInk = secondary;
  for (let i = 0; i < 3; i += 1) {
    for (const s of [palette.bg, palette.surface, palette.cardBg, accentSoft]) {
      accentInk = ensureContrast(accentInk, s);
      secondaryInk = ensureContrast(secondaryInk, s);
    }
  }

  let danger = palette.scheme === 'light' ? '#B3261E' : '#FF8A80';
  for (const s of [palette.bg, palette.surface, palette.cardBg]) {
    danger = ensureContrast(danger, s, 4.5);
  }

  const requestedHeading = cleanHex(theme.headingColor);
  const headingColor = requestedHeading ? ensureContrast(requestedHeading, palette.bg, 4.5) : palette.text;

  const requestedHeaderBg = cleanHex(theme.headerBg);
  const headerBg = requestedHeaderBg ?? palette.bg;
  const headerText = requestedHeaderBg
    ? (contrastRatio(requestedHeaderBg, '#FFFFFF') >= contrastRatio(requestedHeaderBg, '#090A0D') ? '#FFFFFF' : '#090A0D')
    : palette.text;
  const headerMutedRaw = requestedHeaderBg ? ensureContrast(mix(headerText, requestedHeaderBg, 0.24), requestedHeaderBg, 4.5) : palette.muted;
  const headerMuted = requestedHeaderBg && contrastRatio(headerMutedRaw, requestedHeaderBg) < 4.5 ? headerText : headerMutedRaw;
  const headerLine = requestedHeaderBg ? mix(requestedHeaderBg, headerText, 0.18) : palette.line;

  const fonts = resolvePageFonts(theme, platformFonts);

  return {
    '--bg': palette.bg,
    '--surface': palette.surface,
    '--card-bg': palette.cardBg,
    '--text': palette.text,
    '--heading-color': headingColor,
    '--muted': palette.muted,
    '--line': palette.line,
    '--header-bg': headerBg,
    '--header-text': headerText,
    '--header-muted': headerMuted,
    '--header-line': headerLine,
    '--accent': accent,
    '--accent-hover': accentHover,
    '--accent-ink': accentInk,
    '--accent-soft': accentSoft,
    '--secondary': secondary,
    '--secondary-ink': secondaryInk,
    '--on-secondary': readableOn(secondary),
    '--danger': danger,
    '--on-accent': readableOn(accent),
    '--radius': `${radius}px`,
    '--font': fonts.bodyStack,
    '--font-body': fonts.bodyStack,
    '--font-heading': fonts.headingStack,
    '--card-ratio': theme.cardRatio === '4 / 5' ? '4 / 5' : '1 / 1',
    'color-scheme': palette.scheme,
  };
}

export function themeStyle(theme: ThemeConfig, platformFonts: PlatformFont[] = []): string {
  return Object.entries(buildThemeVars(theme, platformFonts))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
}

/** URL de Google Fonts, solo si el nombre es seguro. Si no, null (no se carga nada). */
export function googleFontHref(name?: string): string | null {
  return name ? googleFontCssUrl(name) : null;
}
