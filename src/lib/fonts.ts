import type { FontCategory, FontKind, PlatformFont, ThemeConfig } from '../types.ts';

/**
 * FUENTES DE LA PLATAFORMA (TypeScript puro, con tests)
 * - El superadmin carga fuentes (archivos .woff2/.ttf/.otf/.woff o Google Fonts).
 * - Cada tienda elige como máximo 2 fuentes por página: una para Títulos y otra para Texto normal.
 */

export const MAX_FONT_BYTES = 2 * 1024 * 1024; // 2 MB
export const PLATFORM_FONTS_STORAGE_KEY = 'listo_platform_fonts_v1';

export const SYSTEM_FONT_STACKS: Record<FontKind, string> = {
  sans: `"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`,
  serif: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`,
  rounded: `ui-rounded, "SF Pro Rounded", "Nunito", "Quicksand", system-ui, sans-serif`,
};

export const SYSTEM_FONT_OPTIONS: { id: string; label: string; category: FontCategory; stack: string }[] = [
  { id: 'system-sans', label: 'Sistema · Moderna (Sans)', category: 'sans', stack: SYSTEM_FONT_STACKS.sans },
  { id: 'system-serif', label: 'Sistema · Editorial (Serif)', category: 'serif', stack: SYSTEM_FONT_STACKS.serif },
  { id: 'system-rounded', label: 'Sistema · Amigable (Redondeada)', category: 'sans', stack: SYSTEM_FONT_STACKS.rounded },
];

export const FONT_CATEGORY_LABEL: Record<FontCategory, string> = {
  sans: 'Sans-serif',
  serif: 'Serif',
  display: 'Display / Titulares',
  mono: 'Monoespaciada',
};

const FAMILY_RE = /^[a-zA-Z0-9][a-zA-Z0-9\s\-]{0,58}[a-zA-Z0-9]$/;
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

export function isValidFontFamily(family: unknown): family is string {
  return typeof family === 'string' && FAMILY_RE.test(family.trim());
}

export function cleanFontFamily(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return isValidFontFamily(cleaned) ? cleaned : null;
}

export function fontSlug(raw: string): string {
  return String(raw)
    .replace(/\.(woff2|woff|ttf|otf)$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function isValidFontId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
}

export function googleFontCssUrl(family: string): string | null {
  if (!isValidFontFamily(family)) return null;
  const encoded = family.trim().replace(/\s+/g, '+');
  return `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700;800&display=swap`;
}

export function safeFontUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (/[\u0000-\u001f\u007f\\"'\(\)<>]/.test(raw)) return null;
  const s = raw.trim();
  if (!s || s.length > 3_500_000) return null;
  if (/^https:\/\/[^\s()]+$/i.test(s)) return s;
  if (/^\/[^\s()]+$/i.test(s) && !s.startsWith('//')) return s;
  if (/^data:(?:font\/(?:woff2|woff|ttf|otf)|application\/(?:font-woff2?|x-font-ttf|vnd\.ms-opentype));base64,[a-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  return null;
}

export type FontFileDetection =
  | { ok: true; format: 'woff2' | 'woff' | 'truetype' | 'opentype'; mime: string }
  | { ok: false; error: string };

/** Valida extensión, tamaño y firma binaria real de un archivo de fuente (.woff2, .woff, .ttf, .otf). */
export function detectFontFile(fileName: string, bytes: Uint8Array): FontFileDetection {
  if (!bytes || bytes.byteLength < 12) return { ok: false, error: 'El archivo de fuente está vacío o dañado.' };
  if (bytes.byteLength > MAX_FONT_BYTES) return { ok: false, error: 'La fuente pesa demasiado (máximo 2 MB).' };

  const extMatch = /\.(woff2|woff|ttf|otf)$/i.exec(fileName.trim());
  if (!extMatch) {
    return { ok: false, error: 'Usa un archivo de fuente válido (.woff2, .woff, .ttf o .otf).' };
  }
  const ext = extMatch[1]!.toLowerCase();
  const b0 = bytes[0]!;
  const b1 = bytes[1]!;
  const b2 = bytes[2]!;
  const b3 = bytes[3]!;
  const tag = String.fromCharCode(b0, b1, b2, b3);

  if (ext === 'woff2') {
    if (tag !== 'wOF2') return { ok: false, error: 'El archivo .woff2 no tiene una firma WOFF2 válida.' };
    return { ok: true, format: 'woff2', mime: 'font/woff2' };
  }
  if (ext === 'woff') {
    if (tag !== 'wOFF') return { ok: false, error: 'El archivo .woff no tiene una firma WOFF válida.' };
    return { ok: true, format: 'woff', mime: 'font/woff' };
  }
  if (ext === 'otf') {
    if (tag !== 'OTTO' && !(b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00)) {
      return { ok: false, error: 'El archivo .otf no es una fuente OpenType válida.' };
    }
    return { ok: true, format: 'opentype', mime: 'font/otf' };
  }
  // .ttf
  const isTrueType = (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) || tag === 'true' || tag === 'typ1';
  if (!isTrueType) return { ok: false, error: 'El archivo .ttf no es una fuente TrueType válida.' };
  return { ok: true, format: 'truetype', mime: 'font/ttf' };
}

function seedFont(id: string, name: string, category: FontCategory): PlatformFont {
  return {
    id,
    name,
    family: name,
    category,
    source: 'google',
    url: googleFontCssUrl(name)!,
  };
}

/** Catálogo inicial de fuentes curadas disponibles desde el primer arranque. */
export const SEED_PLATFORM_FONTS: PlatformFont[] = [
  seedFont('plus-jakarta-sans', 'Plus Jakarta Sans', 'sans'),
  seedFont('dm-sans', 'DM Sans', 'sans'),
  seedFont('inter', 'Inter', 'sans'),
  seedFont('outfit', 'Outfit', 'display'),
  seedFont('space-grotesk', 'Space Grotesk', 'display'),
  seedFont('playfair-display', 'Playfair Display', 'serif'),
  seedFont('fraunces', 'Fraunces', 'serif'),
  seedFont('lora', 'Lora', 'serif'),
];

export function sanitizePlatformFont(raw: unknown): PlatformFont | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = isValidFontId(r.id) ? r.id : '';
  const family = cleanFontFamily(r.family ?? r.name);
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : (family ?? '');
  const category: FontCategory = r.category === 'serif' || r.category === 'display' || r.category === 'mono' ? r.category : 'sans';
  const source: 'google' | 'file' = r.source === 'file' ? 'file' : 'google';
  const url = safeFontUrl(r.url);
  if (!id || !family || !name || !url) return null;
  const format = r.format === 'woff2' || r.format === 'woff' || r.format === 'truetype' || r.format === 'opentype'
    ? r.format
    : undefined;
  return {
    id,
    name,
    family,
    category,
    source,
    url,
    ...(format ? { format } : {}),
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
  };
}

function fallbackByKind(font: FontKind | undefined): string {
  return SYSTEM_FONT_STACKS[font ?? 'sans'] ?? SYSTEM_FONT_STACKS.sans;
}

function fallbackByCategory(cat: FontCategory): string {
  if (cat === 'serif') return SYSTEM_FONT_STACKS.serif;
  if (cat === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, monospace';
  return SYSTEM_FONT_STACKS.sans;
}

function resolveSingleFont(
  id: string | undefined,
  legacyKind: FontKind | undefined,
  platformFonts: PlatformFont[],
  legacyGoogleFont?: string,
): { stack: string; loaded?: PlatformFont } {
  if (id === 'system-sans') return { stack: SYSTEM_FONT_STACKS.sans };
  if (id === 'system-serif') return { stack: SYSTEM_FONT_STACKS.serif };
  if (id === 'system-rounded') return { stack: SYSTEM_FONT_STACKS.rounded };

  if (id) {
    const found = platformFonts.find((f) => f.id === id);
    if (found) {
      const clean = sanitizePlatformFont(found);
      if (clean) {
        return {
          stack: `"${clean.family}", ${fallbackByCategory(clean.category)}`,
          loaded: clean,
        };
      }
    }
    const seeded = SEED_PLATFORM_FONTS.find((f) => f.id === id);
    if (seeded) {
      return {
        stack: `"${seeded.family}", ${fallbackByCategory(seeded.category)}`,
        loaded: seeded,
      };
    }
  }

  // Compatibilidad con configuraciones antiguas que usaban `googleFont`
  const gClean = cleanFontFamily(legacyGoogleFont);
  if (!id && gClean) {
    const css = googleFontCssUrl(gClean);
    if (css) {
      return {
        stack: `"${gClean}", ${fallbackByKind(legacyKind)}`,
        loaded: { id: fontSlug(gClean), name: gClean, family: gClean, category: legacyKind === 'serif' ? 'serif' : 'sans', source: 'google', url: css },
      };
    }
  }

  return { stack: fallbackByKind(legacyKind) };
}

export interface ResolvedPageFonts {
  headingStack: string;
  bodyStack: string;
  /** Máximo 2 fuentes externas cargadas por página (deduplicadas si ambas son iguales). */
  loaded: PlatformFont[];
  /** Hojas de estilo (Google Fonts) seguras. */
  stylesheets: string[];
  /** Reglas @font-face para fuentes subidas en archivo (.woff2, .ttf, .otf, .woff). */
  fontFacesCss: string;
}

export function buildFontFaceCss(fonts: PlatformFont[]): string {
  const rules: string[] = [];
  for (const f of fonts) {
    if (f.source !== 'file') continue;
    const clean = sanitizePlatformFont(f);
    if (!clean) continue;
    const fmt = clean.format ? ` format("${clean.format}")` : '';
    rules.push(
      `@font-face{font-family:"${clean.family}";src:url("${clean.url}")${fmt};font-weight:100 900;font-style:normal;font-display:swap;}`,
    );
  }
  return rules.join('\n');
}

export function resolvePageFonts(
  theme: Pick<ThemeConfig, 'font' | 'headingFont' | 'bodyFont' | 'googleFont'>,
  platformFonts: PlatformFont[] = [],
): ResolvedPageFonts {
  const heading = resolveSingleFont(theme.headingFont, theme.font, platformFonts, theme.googleFont);
  const body = resolveSingleFont(theme.bodyFont, theme.font, platformFonts, theme.googleFont);

  const loadedMap = new Map<string, PlatformFont>();
  for (const candidate of [heading.loaded, body.loaded]) {
    if (candidate && loadedMap.size < 2) {
      loadedMap.set(candidate.id, candidate);
    }
  }
  const loaded = [...loadedMap.values()].slice(0, 2);
  const stylesheets = [...new Set(loaded.filter((f) => f.source === 'google').map((f) => f.url))];
  const fontFacesCss = buildFontFaceCss(loaded);

  return {
    headingStack: heading.stack,
    bodyStack: body.stack,
    loaded,
    stylesheets,
    fontFacesCss,
  };
}
