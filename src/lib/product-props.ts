/**
 * OPCIONES (talla, color…) Y PROPIEDADES (material, peso…) DEL PRODUCTO — piezas puras, con tests.
 *
 * - Opciones: lo que el cliente ELIGE. Si un valor trae `hex` se dibuja como muestra de color clicable.
 * - Propiedades: datos fijos del producto (nombre + valor), como las «propiedades» de Obsidian. Se ven en una tabla en la ficha.
 */
import type { OptionValue, ProductOption } from '../types.ts';

export const MAX_OPTIONS = 6;
export const MAX_VALUES = 20;
export const MAX_SPECS = 20;
const MAX_LABEL = 40;
const MAX_SPEC_VALUE = 160;

// ---------- Colores ----------

export const COLOR_PRESETS: readonly { label: string; hex: string }[] = [
  { label: 'Negro', hex: '#111111' },
  { label: 'Blanco', hex: '#FFFFFF' },
  { label: 'Gris', hex: '#8A8F98' },
  { label: 'Plateado', hex: '#C0C5CC' },
  { label: 'Rojo', hex: '#D93636' },
  { label: 'Vinotinto', hex: '#7A1F2B' },
  { label: 'Naranja', hex: '#F28C28' },
  { label: 'Amarillo', hex: '#F5C518' },
  { label: 'Dorado', hex: '#D4AF37' },
  { label: 'Verde', hex: '#2E9E5B' },
  { label: 'Celeste', hex: '#5BC0EB' },
  { label: 'Azul', hex: '#2F6FDE' },
  { label: 'Azul marino', hex: '#1F2A5C' },
  { label: 'Morado', hex: '#7B4FD6' },
  { label: 'Rosado', hex: '#F06FA8' },
  { label: 'Beige', hex: '#D9C4A0' },
  { label: 'Marrón', hex: '#7A4B2A' },
];

/** '#abc', 'ABCDEF' → '#AABBCC' / '#ABCDEF'. Cualquier otra cosa → undefined (nunca llega texto raro al estilo de la página). */
export function normalizeHex(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return undefined;
  const h = m[1]!.length === 3 ? m[1]!.split('').map((c) => c + c).join('') : m[1]!;
  return `#${h.toUpperCase()}`;
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Nombre en español del color de la lista más parecido (para sugerir «Rojo» al elegir un rojo con el selector). */
export function nearestColorName(hex: string): string {
  const n = normalizeHex(hex);
  if (!n) return '';
  const [r, g, b] = rgb(n);
  let best = COLOR_PRESETS[0]!;
  let bestD = Infinity;
  for (const p of COLOR_PRESETS) {
    const [pr, pg, pb] = rgb(p.hex);
    // Distancia «de ojo humano» barata: el verde pesa más que el azul.
    const d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best.label;
}

/** Color de texto legible (negro o blanco) encima de un fondo `hex`. */
export function inkFor(hex: string): '#111111' | '#FFFFFF' {
  const n = normalizeHex(hex);
  if (!n) return '#111111';
  const [r, g, b] = rgb(n);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#FFFFFF';
}

// ---------- Valores de una opción ----------

const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export const isColorOption = (o: Pick<ProductOption, 'values'>) => o.values.some((v) => !!v.hex);

/** «S, M | L» → ['S','M','L'] (acepta coma, barra, punto y coma y saltos de línea). */
export function splitValues(text: string): string[] {
  return text.split(/[,|;\n]+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Si el nombre ya existe, agrega un número: «Rojo» → «Rojo 2». */
export function uniqueLabel(values: OptionValue[], label: string, ignoreIndex = -1): string {
  const base = label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
  const taken = new Set(values.filter((_, i) => i !== ignoreIndex).map((v) => key(v.label)));
  if (!taken.has(key(base))) return base;
  for (let n = 2; n < 100; n += 1) {
    const c = `${base.slice(0, MAX_LABEL - 3)} ${n}`;
    if (!taken.has(key(c))) return c;
  }
  return base;
}

/** Agrega un valor sin repetir (ignora mayúsculas y tildes). Devuelve la misma lista si no hay nada que agregar. */
export function addValue(values: OptionValue[], label: string, hex?: string): OptionValue[] {
  const l = label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
  if (!l || values.length >= MAX_VALUES || values.some((v) => key(v.label) === key(l))) return values;
  const h = normalizeHex(hex);
  return [...values, h ? { label: l, hex: h } : { label: l }];
}

/** Agrega varios valores escritos con comas. */
export function addValues(values: OptionValue[], text: string): OptionValue[] {
  return splitValues(text).reduce((acc, l) => addValue(acc, l), values);
}

/**
 * Cambia el color de la muestra `i`. Si el nombre estaba vacío o era el sugerido automáticamente,
 * se actualiza solo al nombre del nuevo color; si la persona lo escribió ella, se respeta.
 */
export function recolor(values: OptionValue[], i: number, hex: string): OptionValue[] {
  const v = values[i];
  const h = normalizeHex(hex);
  if (!v || !h) return values;
  const wasAuto = !v.label.trim() || (!!v.hex && v.label === nearestColorName(v.hex));
  const label = wasAuto ? uniqueLabel(values, nearestColorName(h), i) : v.label;
  return values.map((x, k) => (k === i ? { label, hex: h } : x));
}

/** Pasa una opción a «colores» (cada valor recibe un color) o de vuelta a texto (se quitan los colores). */
export function setColorMode(opt: ProductOption, on: boolean): ProductOption {
  if (!on) return { ...opt, values: opt.values.map((v) => ({ label: v.label })) };
  return {
    ...opt,
    values: opt.values.map((v) => {
      if (v.hex) return v;
      const p = COLOR_PRESETS.find((c) => key(c.label) === key(v.label));
      return { label: v.label, hex: p?.hex ?? '#808080' };
    }),
  };
}

// ---------- Limpieza antes de guardar ----------

/** Deja las opciones listas para guardar: sin vacías ni repetidas, colores válidos, con límites. */
export function cleanOptions(input: unknown): ProductOption[] {
  if (!Array.isArray(input)) return [];
  const out: ProductOption[] = [];
  const names = new Set<string>();
  for (const raw of input) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<ProductOption>;
    const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : '';
    if (!name || names.has(key(name))) continue;
    let values: OptionValue[] = [];
    for (const v of Array.isArray(o.values) ? o.values : []) {
      const x = (v && typeof v === 'object' ? v : {}) as Partial<OptionValue>;
      values = addValue(values, typeof x.label === 'string' ? x.label : '', x.hex);
    }
    if (!values.length) continue;
    names.add(key(name));
    const next: ProductOption = { name, values };
    if (o.kind === 'radio') next.kind = 'radio';
    if (o.required === true) next.required = true;
    out.push(next);
    if (out.length >= MAX_OPTIONS) break;
  }
  return out;
}

// ---------- Propiedades (nombre + valor) ----------

export interface Spec { label: string; value: string }

/** Nombres típicos para autocompletar al agregar una propiedad. */
export const SPEC_SUGGESTIONS = [
  'Marca', 'Modelo', 'Material', 'Color', 'Medidas', 'Peso', 'Capacidad', 'Tamaño', 'Origen',
  'Garantía', 'Cuidado', 'Composición', 'Potencia', 'Voltaje', 'Contenido', 'Incluye',
] as const;

/** Propiedades limpias: sin filas incompletas ni nombres repetidos (gana la primera), con límites. */
export function cleanSpecs(input: unknown): Spec[] {
  if (!Array.isArray(input)) return [];
  const out: Spec[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : '';
    const value = typeof r.value === 'string' ? r.value.replace(/\s+/g, ' ').trim().slice(0, MAX_SPEC_VALUE) : '';
    if (!label || !value || seen.has(key(label))) continue;
    seen.add(key(label));
    out.push({ label, value });
    if (out.length >= MAX_SPECS) break;
  }
  return out;
}

/** Une propiedades nuevas a las existentes SIN pisar las que ya están (por nombre). */
export function mergeSpecs(current: Spec[], extra: Spec[]): Spec[] {
  return cleanSpecs([...current, ...extra]);
}
