/**
 * SVG SEGURO (sin DOM: sirve en el servidor, en el navegador y en los tests).
 *
 * Los iconos los sube solo el super admin, pero igual se limpian: se reconstruye el SVG desde cero con una lista
 * de etiquetas y atributos permitidos. Todo lo demás (script, style, imágenes, enlaces, onclick…) se descarta.
 * El resultado siempre empieza con `<svg viewBox="…">` y no trae tamaño fijo: el tamaño lo pone quien lo dibuja.
 */

export const MAX_SVG_BYTES = 20_000;

/** Icono de la biblioteca de la plataforma. */
export interface LibraryIcon { slug: string; name: string; svg: string }

const TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask']);
// Nombres en minúscula → como deben escribirse en el SVG.
const TAG_CASE: Record<string, string> = { lineargradient: 'linearGradient', radialgradient: 'radialGradient', clippath: 'clipPath' };

const ATTRS = new Set([
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'transform', 'id',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset',
  'fill-rule', 'clip-rule', 'fill-opacity', 'stroke-opacity', 'opacity', 'offset', 'stop-color', 'stop-opacity',
  'clip-path', 'mask', 'gradientunits', 'gradienttransform', 'clippathunits', 'fx', 'fy',
]);
const ATTR_CASE: Record<string, string> = { gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform', clippathunits: 'clipPathUnits' };

// Valores: números, colores, funciones simples (translate, rotate, url(#id)), nada de javascript:, data:, http…
const VALUE_OK = /^[\w\s.,#%()\-+]*$/;
const url = /url\(\s*([^)]*)\)/gi;

function safeValue(v: string): string | null {
  const t = v.trim();
  if (t.length > 4000 || !VALUE_OK.test(t)) return null;
  if (/javascript|expression|data:|&#/i.test(t)) return null;
  // url() solo hacia un id del mismo archivo: url(#grad)
  for (const m of t.matchAll(url)) if (!/^#[\w-]+$/.test(m[1]!.trim())) return null;
  return t;
}

export interface SvgResult {
  ok: boolean;
  /** SVG limpio y listo para pintar (solo si ok). */
  svg: string;
  /** Texto para el usuario cuando no se pudo. */
  error?: string;
}

const fail = (error: string): SvgResult => ({ ok: false, svg: '', error });

export function sanitizeSvg(input: unknown): SvgResult {
  if (typeof input !== 'string') return fail('El archivo no es un SVG.');
  const raw = input.replace(/^\uFEFF/, '').trim();
  if (!raw) return fail('El archivo está vacío.');
  if (new TextEncoder().encode(raw).length > MAX_SVG_BYTES) return fail('El SVG pesa demasiado (máximo 20 KB). Optimízalo antes de subirlo.');
  if (/<!ENTITY|<!DOCTYPE\s[^>]*\[/i.test(raw)) return fail('El SVG trae definiciones externas que no se permiten.');

  // Quitamos comentarios, XML header, doctype, y el contenido de style/script/foreignObject (se descarta con su texto).
  let src = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<(script|style|foreignObject|title|desc|metadata)\b[\s\S]*?<\/\1\s*>/gi, '');
  if (!/^<svg[\s>]/i.test(src)) return fail('No parece un SVG (debe empezar con <svg>).');

  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g;
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

  let out = '';
  let depth = 0;
  let viewBox: string | undefined;
  let rootAttrs = '';
  let seenRoot = false;
  const stack: string[] = [];
  let count = 0;

  for (const m of src.matchAll(tagRe)) {
    const closing = m[1] === '/';
    const lower = m[2]!.toLowerCase();
    const known = TAGS.has(lower);
    const name = TAG_CASE[lower] ?? lower;
    const selfClose = m[4] === '/';

    if (closing) {
      if (!known) continue;
      if (stack[stack.length - 1] === name) {
        stack.pop();
        depth--;
        if (name === 'svg') { out += '</svg>'; break; }
        out += `</${name}>`;
      }
      continue;
    }
    if (!known) continue; // etiqueta no permitida: se omite (sus hijos permitidos sí se conservan, p. ej. un <a> que envuelve un path)
    if (++count > 400) return fail('El SVG tiene demasiados elementos.');

    let attrs = '';
    let attrValues: Record<string, string> = {};
    for (const a of m[3]!.matchAll(attrRe)) {
      const key = a[1]!.toLowerCase();
      const val = a[2] ?? a[3] ?? '';
      if (name === 'svg') {
        if (key === 'viewbox') {
          const nums = val.trim().split(/[\s,]+/).map(Number);
          if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) viewBox = nums.join(' ');
        } else if (['width', 'height'].includes(key)) attrValues[key] = val;
        else if (['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'clip-rule', 'opacity'].includes(key)) {
          const s = safeValue(val);
          if (s !== null) rootAttrs += ` ${key}="${s}"`;
        }
        continue;
      }
      if (!ATTRS.has(key)) continue;
      const s = safeValue(val);
      if (s === null) continue;
      attrs += ` ${ATTR_CASE[key] ?? key}="${s}"`;
    }

    if (name === 'svg') {
      if (seenRoot) continue; // <svg> anidados se ignoran
      seenRoot = true;
      if (!viewBox) {
        const w = parseFloat(attrValues.width ?? ''), h = parseFloat(attrValues.height ?? '');
        if (w > 0 && h > 0) viewBox = `0 0 ${w} ${h}`;
        else return fail('El SVG necesita viewBox (o width y height) para poder escalarlo.');
      }
      out += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${rootAttrs}>`;
      stack.push('svg');
      depth++;
      if (selfClose) return fail('El SVG está vacío.');
      continue;
    }
    if (!seenRoot) continue;
    out += `<${name}${attrs}${selfClose ? '/>' : '>'}`;
    if (!selfClose) { stack.push(name); depth++; }
  }

  if (!seenRoot) return fail('No parece un SVG válido.');
  // Cerrar lo que haya quedado abierto
  while (stack.length) out += `</${stack.pop()}>`;
  if (!/<(path|circle|ellipse|rect|line|polyline|polygon)\b/.test(out)) return fail('El SVG no tiene formas dibujables.');
  return { ok: true, svg: out };
}

/** "Mi Icono Bonito.svg" → "mi-icono-bonito" (identificador estable, sin acentos). */
export function iconSlug(name: string): string {
  return String(name)
    .replace(/\.svg$/i, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Prefijo con el que se guarda un icono de la biblioteca en la configuración: "lib:mi-icono". */
export const LIB_PREFIX = 'lib:';
export const isLibIcon = (v: unknown): v is string => typeof v === 'string' && v.startsWith(LIB_PREFIX) && v.length > LIB_PREFIX.length;
export const libSlug = (v: string) => v.slice(LIB_PREFIX.length);

/** SVG de un icono `lib:<slug>` si existe en la biblioteca (se vuelve a limpiar por seguridad); si no, undefined. */
export function libSvg(name: string | undefined, icons: Record<string, string> | undefined): string | undefined {
  if (!name || !isLibIcon(name) || !icons) return undefined;
  const raw = icons[libSlug(name)];
  if (!raw) return undefined;
  const r = sanitizeSvg(raw);
  return r.ok ? r.svg : undefined;
}

/** Slugs de la biblioteca que usa una lista de nombres de icono (sin repetir). */
export function usedLibSlugs(names: Array<string | undefined>): string[] {
  return [...new Set(names.filter(isLibIcon).map(libSlug))];
}
