import { deepClone } from './clone.ts';
import type { AdminProduct } from '../admin/types.ts';
import type { Category, Img, ProductOption } from '../types.ts';
import { parseCsv, toCsv } from './csv.ts';
import { normalizeText } from './filters.ts';
import { parsePrice, parseStock, slugify, uniqueSlug } from './products-admin.ts';

/**
 * IMPORTAR PRODUCTOS DESDE CSV (archivo o texto pegado)
 *
 * Pasos (todo es puro y se prueba con tests; la pantalla solo lo dibuja):
 *   1) analyzeImport()  -> lee el texto, adivina qué es cada columna y revisa CADA fila (sin guardar nada).
 *   2) El usuario ve la vista previa: filas correctas, avisos y errores, y puede cambiar el significado de una columna.
 *   3) buildProducts()  -> convierte las filas válidas en productos completos (con id y enlace únicos) para enviarlos a la cola.
 *
 * Reglas: una fila con error no se importa (las demás sí) · un producto repetido se actualiza u omite según elija el usuario ·
 * las categorías que no existan se crean (se admiten 2 niveles: «Ropa > Camisetas»).
 */

export const IMPORT_LIMIT = 1000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export type ImportField =
  | 'name' | 'price' | 'compare' | 'stock' | 'category' | 'description'
  | 'subtitle' | 'sku' | 'badge' | 'active' | 'images' | 'options' | 'slug';

export const FIELD_LABEL: Record<ImportField, string> = {
  name: 'Nombre',
  price: 'Precio',
  compare: 'Precio anterior',
  stock: 'Stock',
  category: 'Categoría',
  description: 'Descripción',
  subtitle: 'Subtítulo',
  sku: 'SKU / código',
  badge: 'Etiqueta',
  active: 'Visible',
  images: 'Imágenes (URLs)',
  options: 'Opciones (talla, color…)',
  slug: 'Enlace',
};

/** Nombres de columna que se reconocen (sin tildes ni mayúsculas). Español e inglés. */
const ALIASES: Record<ImportField, string[]> = {
  name: ['nombre', 'producto', 'titulo', 'title', 'name', 'product', 'articulo', 'item'],
  price: ['precio', 'price', 'precio usd', 'precio $', 'costo', 'pvp', 'precio actual', 'precio venta'],
  compare: ['precio anterior', 'precio normal', 'precio antes', 'antes', 'precio regular', 'compare at price', 'compare price', 'regular price', 'precio tachado'],
  stock: ['stock', 'inventario', 'cantidad', 'existencia', 'existencias', 'disponible', 'qty', 'quantity'],
  category: ['categoria', 'category', 'categorias', 'rubro', 'tipo', 'familia'],
  description: ['descripcion', 'description', 'detalle', 'detalles', 'texto'],
  subtitle: ['subtitulo', 'subtitle', 'resumen'],
  sku: ['sku', 'codigo', 'code', 'referencia', 'ref', 'codigo de barras', 'barcode'],
  badge: ['etiqueta', 'badge', 'sello', 'insignia', 'tag'],
  active: ['activo', 'visible', 'active', 'publicado', 'mostrar', 'estado'],
  images: ['imagenes', 'imagen', 'fotos', 'foto', 'images', 'image', 'url imagen', 'imagen url', 'image url', 'photos'],
  options: ['opciones', 'caracteristicas', 'variantes', 'options', 'variants', 'tallas y colores'],
  slug: ['enlace', 'slug', 'url', 'handle'],
};

const aliasToField = new Map<string, ImportField>();
for (const [field, list] of Object.entries(ALIASES) as [ImportField, string[]][]) for (const a of list) aliasToField.set(a, field);

/** Orden que se asume cuando el texto pegado NO trae fila de títulos. */
const HEADERLESS: ImportField[] = ['name', 'price', 'stock', 'category', 'description'];

export type ColumnMap = (ImportField | '')[];

export function guessMapping(headers: string[]): ColumnMap {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const field = aliasToField.get(normalizeText(h).replace(/[*:]+$/g, '').replace(/\s+/g, ' '));
    if (!field || used.has(field)) return '';
    used.add(field);
    return field;
  });
}

// ---------- Análisis ----------

export type RowStatus = 'ok' | 'warn' | 'error' | 'skip';

export interface ImportRow {
  /** Número de línea del archivo (para decir "fila 14"). */
  line: number;
  status: RowStatus;
  /** Avisos y errores en lenguaje simple. */
  issues: string[];
  /** Qué se hará con la fila. */
  action: 'create' | 'update' | 'none';
  /** Si action = 'update': el producto existente. */
  matchId?: string;
  /** Datos ya limpios (solo de las columnas presentes y con valor). */
  data: Partial<{
    name: string; price: number; compareAtPrice: number; stock: number | null; description: string; subtitle: string;
    sku: string; badge: string; active: boolean; images: Img[]; options: ProductOption[]; slug: string;
  }>;
  /** Ruta de categoría pedida: ['Ropa', 'Camisetas']. */
  category?: string[];
}

export interface ImportAnalysis {
  delimiter: string;
  headers: string[];
  hasHeader: boolean;
  mapping: ColumnMap;
  rows: ImportRow[];
  /** Categorías que no existen y se crearán (cada una es una ruta completa, padres primero). */
  newCategories: string[][];
  counts: { total: number; create: number; update: number; warn: number; error: number; skip: number };
  /** Problemas de todo el archivo (no de una fila). */
  fatal: string[];
}

export interface AnalyzeContext {
  products: AdminProduct[];
  categories: Category[];
  /** Qué hacer si el producto ya existe. */
  onExisting: 'update' | 'skip';
  /** Para cambiar el significado de las columnas a mano. Si falta, se adivina. */
  mapping?: ColumnMap;
  /** Para forzar si la primera fila son los títulos. Si falta, se adivina. */
  hasHeader?: boolean;
}

const YES = new Set(['si', 'sí', 's', 'yes', 'y', 'true', '1', 'activo', 'visible', 'publicado', 'x']);
const NO = new Set(['no', 'n', 'false', '0', 'inactivo', 'oculto', 'borrador', 'agotado']);

export function parseBool(v: string): boolean | undefined {
  const t = normalizeText(v);
  if (YES.has(t)) return true;
  if (NO.has(t)) return false;
  return undefined;
}

const CATEGORY_SEP = /\s*(?:>|\/|»|›)\s*/;

export function parseCategoryPath(v: string): string[] {
  return v.split(CATEGORY_SEP).map((s) => s.trim()).filter(Boolean);
}

const URL_RE = /^https?:\/\/\S+$/i;

export function parseImages(v: string): { images: string[]; ignored: string[] } {
  const images: string[] = [];
  const ignored: string[] = [];
  for (const token of v.split(/[\s|;]+/).filter(Boolean)) (URL_RE.test(token) ? images : ignored).push(token);
  return { images: [...new Set(images)], ignored };
}

const HEX = /^#?([0-9a-f]{6})$/i;
const MAX_OPTIONS = 6;
const MAX_VALUES = 20;

/** "Talla: S|M|L; Color: Rojo=#C0392B|Azul" -> opciones del producto. */
export function parseOptions(v: string): { options: ProductOption[]; notes: string[] } {
  const options: ProductOption[] = [];
  const notes: string[] = [];
  for (const chunk of v.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const at = chunk.indexOf(':');
    if (at < 1) {
      notes.push(`«${chunk.slice(0, 30)}» no tiene el formato Nombre: valor1|valor2`);
      continue;
    }
    const name = chunk.slice(0, at).trim().slice(0, 40);
    const values: ProductOption['values'] = [];
    for (const raw of chunk.slice(at + 1).split('|').map((s) => s.trim()).filter(Boolean)) {
      const eq = raw.lastIndexOf('=');
      const hex = eq > 0 ? HEX.exec(raw.slice(eq + 1).trim()) : null;
      const label = (hex ? raw.slice(0, eq) : raw).trim().slice(0, 40);
      if (!label || values.some((x) => normalizeText(x.label) === normalizeText(label))) continue;
      values.push(hex ? { label, hex: `#${hex[1]!.toUpperCase()}` } : { label });
    }
    if (!name || values.length === 0) {
      notes.push(`La opción «${name || chunk.slice(0, 20)}» no tiene valores`);
      continue;
    }
    if (values.length > MAX_VALUES) notes.push(`«${name}» tiene más de ${MAX_VALUES} valores; se usaron los primeros ${MAX_VALUES}`);
    options.push({ name, values: values.slice(0, MAX_VALUES) });
  }
  if (options.length > MAX_OPTIONS) notes.push(`Más de ${MAX_OPTIONS} opciones; se usaron las primeras ${MAX_OPTIONS}`);
  return { options: options.slice(0, MAX_OPTIONS), notes };
}

export function analyzeImport(text: string, ctx: AnalyzeContext): ImportAnalysis {
  const parsed = parseCsv(text);
  const fatal: string[] = [];
  const empty: ImportAnalysis = {
    delimiter: parsed.delimiter, headers: [], hasHeader: true, mapping: [], rows: [], newCategories: [],
    counts: { total: 0, create: 0, update: 0, warn: 0, error: 0, skip: 0 }, fatal,
  };
  if (parsed.unclosedQuote) fatal.push('Hay unas comillas (") sin cerrar. Revisa el archivo: puede estar dañado.');
  if (parsed.rows.length === 0) {
    fatal.push('No encontré datos. Pega el texto o elige un archivo CSV.');
    return empty;
  }

  // ¿La primera fila son los títulos? Sí si reconocemos al menos «nombre» o «precio».
  const first = parsed.rows[0]!;
  const guess = guessMapping(first);
  const hasHeader = ctx.hasHeader ?? (guess.includes('name') || guess.includes('price'));
  const headers = hasHeader ? first : first.map((_, i) => `Columna ${i + 1}`);
  const mapping: ColumnMap = ctx.mapping && ctx.mapping.length === headers.length
    ? ctx.mapping
    : hasHeader ? guess : headers.map((_, i) => HEADERLESS[i] ?? '');
  const body = hasHeader ? parsed.rows.slice(1) : parsed.rows;
  const lines = hasHeader ? parsed.lines.slice(1) : parsed.lines;

  const col = (f: ImportField) => mapping.indexOf(f);
  if (col('name') === -1) fatal.push('Falta la columna «Nombre». Elige cuál columna es el nombre del producto.');
  if (col('price') === -1) fatal.push('Falta la columna «Precio». Elige cuál columna es el precio.');
  if (body.length === 0) fatal.push('El archivo solo tiene los títulos de las columnas, sin productos.');
  if (body.length > IMPORT_LIMIT) fatal.push(`Máximo ${IMPORT_LIMIT} productos por importación (tu archivo tiene ${body.length}). Divídelo en partes.`);
  if (fatal.length) return { ...empty, headers, hasHeader, mapping, fatal };

  // Productos existentes para detectar repetidos: por SKU y por nombre.
  const bySku = new Map<string, AdminProduct>();
  const byName = new Map<string, AdminProduct>();
  for (const p of ctx.products) {
    if (p.sku) bySku.set(normalizeText(p.sku), p);
    byName.set(normalizeText(p.name), p);
  }
  // Categorías existentes por ruta normalizada.
  const catPath = new Map<string, Category>();
  const byId = new Map(ctx.categories.map((c) => [c.id, c]));
  for (const c of ctx.categories) {
    const parent = c.parentId ? byId.get(c.parentId) : undefined;
    catPath.set(parent ? `${normalizeText(parent.name)}>${normalizeText(c.name)}` : normalizeText(c.name), c);
  }
  const newCats = new Map<string, string[]>();
  const seenSku = new Set<string>();
  const seenName = new Set<string>();

  const rows: ImportRow[] = body.map((cells, idx): ImportRow => {
    const get = (f: ImportField) => (col(f) === -1 ? '' : (cells[col(f)] ?? '').trim());
    const has = (f: ImportField) => col(f) !== -1 && get(f) !== '';
    const row: ImportRow = { line: lines[idx] ?? idx + 2, status: 'ok', issues: [], action: 'create', data: {} };
    const err = (m: string) => { row.issues.push(m); row.status = 'error'; };
    const warn = (m: string) => { row.issues.push(m); if (row.status === 'ok') row.status = 'warn'; };

    const name = get('name');
    if (name.length < 2) err('Falta el nombre (mínimo 2 letras).');
    else if (name.length > 120) err('El nombre pasa de 120 letras.');
    else row.data.name = name;

    const priceText = get('price');
    const price = priceText === '' ? null : parsePrice(priceText);
    if (price === null) err(priceText === '' ? 'Falta el precio.' : `El precio «${priceText.slice(0, 20)}» no es válido.`);
    else row.data.price = price;

    if (has('compare')) {
      const c = parsePrice(get('compare'));
      if (c === null) warn('El precio anterior no es válido; se ignoró.');
      else if (price !== null && c <= price) warn('El precio anterior no es mayor que el precio; se ignoró.');
      else row.data.compareAtPrice = c;
    }
    if (col('stock') !== -1) {
      const t = get('stock');
      if (/^(ilimitado|sin limite|∞|-)$/i.test(normalizeText(t))) row.data.stock = null;
      else if (t !== '') {
        const s = parseStock(t);
        if (s === undefined) warn(`El stock «${t.slice(0, 12)}» no es un número entero; se ignoró.`);
        else row.data.stock = s;
      }
    }
    if (has('active')) {
      const b = parseBool(get('active'));
      if (b === undefined) warn(`«${get('active').slice(0, 12)}» no se entiende como sí/no en «Visible»; se ignoró.`);
      else row.data.active = b;
    }
    for (const f of ['description', 'subtitle', 'sku', 'badge'] as const) {
      if (!has(f)) continue;
      const v = get(f);
      const max = f === 'description' ? 5000 : f === 'subtitle' ? 160 : f === 'sku' ? 60 : 30;
      if (v.length > max) { warn(`«${FIELD_LABEL[f]}» pasa de ${max} letras; se recortó.`); row.data[f] = v.slice(0, max); }
      else row.data[f] = v;
    }
    if (has('slug')) row.data.slug = get('slug');
    if (has('images')) {
      const { images, ignored } = parseImages(get('images'));
      if (ignored.length) warn(`${ignored.length} imagen(es) ignorada(s): deben ser enlaces que empiecen con http o https.`);
      if (images.length > 8) warn('Más de 8 imágenes; se usaron las primeras 8.');
      if (images.length) row.data.images = images.slice(0, 8).map((src) => ({ src, alt: name }));
    }
    if (has('options')) {
      const { options, notes } = parseOptions(get('options'));
      for (const n of notes) warn(n);
      if (options.length) row.data.options = options;
    }
    if (has('category')) {
      const path = parseCategoryPath(get('category'));
      if (path.length > 2) err('Solo se permiten 2 niveles de categoría (Padre > Hija).');
      else if (path.length) row.category = path;
    }

    // ¿Repetido dentro del mismo archivo?
    const sku = row.data.sku ? normalizeText(row.data.sku) : '';
    const nm = name ? normalizeText(name) : '';
    if ((sku && seenSku.has(sku)) || (!sku && nm && seenName.has(nm))) {
      row.action = 'none';
      row.status = row.status === 'error' ? 'error' : 'skip';
      row.issues.push('Está repetido en el archivo; se usa solo la primera vez.');
      return row;
    }
    if (sku) seenSku.add(sku);
    if (nm) seenName.add(nm);

    // ¿Ya existe en la tienda?
    const existing = (sku && bySku.get(sku)) || (nm ? byName.get(nm) : undefined);
    if (existing && row.status !== 'error') {
      if (ctx.onExisting === 'skip') {
        row.action = 'none';
        row.status = 'skip';
        row.issues.push('Ya existe en tu tienda; se omitió.');
        return row;
      }
      row.action = 'update';
      row.matchId = existing.id;
      row.issues.push('Ya existe: se actualizará.');
    }

    // Categoría: ¿existe o hay que crearla?
    if (row.category && row.status !== 'error') {
      const key = row.category.map(normalizeText).join('>');
      if (!catPath.has(key)) {
        const parentKey = normalizeText(row.category[0]!);
        if (row.category.length === 2 && !catPath.has(parentKey)) newCats.set(parentKey, [row.category[0]!]);
        newCats.set(key, row.category);
        row.issues.push(`Se creará la categoría «${row.category.join(' > ')}».`);
      }
    } else if (!row.category && row.action === 'create' && row.status !== 'error') {
      if (!catPath.has(normalizeText(DEFAULT_CATEGORY))) newCats.set(normalizeText(DEFAULT_CATEGORY), [DEFAULT_CATEGORY]);
      row.issues.push(`Sin categoría: quedará en «${DEFAULT_CATEGORY}».`);
    }
    if (row.status === 'error') row.action = 'none';
    return row;
  });

  const counts = { total: rows.length, create: 0, update: 0, warn: 0, error: 0, skip: 0 };
  for (const r of rows) {
    if (r.status === 'error') counts.error += 1;
    else if (r.status === 'skip') counts.skip += 1;
    else {
      if (r.action === 'create') counts.create += 1;
      if (r.action === 'update') counts.update += 1;
      if (r.status === 'warn') counts.warn += 1;
    }
  }
  // Padres antes que hijas (la base de datos lo exige).
  const newCategories = [...newCats.values()].sort((a, b) => a.length - b.length);
  return { delimiter: parsed.delimiter, headers, hasHeader, mapping, rows, newCategories, counts, fatal };
}

// ---------- Armado de los productos ----------

export const DEFAULT_CATEGORY = 'General';

export interface BuildContext {
  products: AdminProduct[];
  categories: Category[];
  /** Id de cada categoría nueva, por su ruta normalizada («ropa>camisetas»). Lo llena la pantalla al crearlas. */
  createdCategoryIds: Map<string, string>;
  newId: () => string;
  now: Date;
}

export const categoryKey = (path: string[]) => path.map(normalizeText).join('>');

export function buildProducts(analysis: ImportAnalysis, ctx: BuildContext): AdminProduct[] {
  const iso = ctx.now.toISOString();
  const taken = new Set<string>(ctx.products.flatMap((p) => [p.slug, ...(p.previousSlugs ?? [])]));
  const byId = new Map(ctx.products.map((p) => [p.id, p]));
  const catById = new Map(ctx.categories.map((c) => [c.id, c]));
  const existingCat = new Map<string, string>();
  for (const c of ctx.categories) {
    const parent = c.parentId ? catById.get(c.parentId) : undefined;
    existingCat.set(parent ? categoryKey([parent.name, c.name]) : categoryKey([c.name]), c.id);
  }
  const catId = (path: string[] | undefined): string => {
    const key = categoryKey(path ?? [DEFAULT_CATEGORY]);
    return existingCat.get(key) ?? ctx.createdCategoryIds.get(key) ?? '';
  };
  let position = Math.max(0, ...ctx.products.map((p) => p.position));
  const out: AdminProduct[] = [];

  for (const row of analysis.rows) {
    if (row.status === 'error' || row.status === 'skip' || row.action === 'none') continue;
    const d = row.data;
    if (row.action === 'update' && row.matchId) {
      const cur = byId.get(row.matchId);
      if (!cur) continue;
      const next: AdminProduct = { ...deepClone(cur), updatedAt: iso };
      if (d.name !== undefined) next.name = d.name;
      if (d.price !== undefined) next.price = d.price;
      if (d.compareAtPrice !== undefined) next.compareAtPrice = d.compareAtPrice;
      else if (d.price !== undefined && next.compareAtPrice !== undefined && next.compareAtPrice <= d.price) delete next.compareAtPrice;
      if (d.stock !== undefined) next.stock = d.stock;
      if (d.active !== undefined) next.active = d.active;
      for (const f of ['description', 'subtitle', 'sku', 'badge'] as const) if (d[f] !== undefined) next[f] = d[f];
      if (d.images) next.images = d.images;
      if (d.options) next.options = d.options;
      if (row.category) next.categoryId = catId(row.category) || next.categoryId;
      out.push(next);
      continue;
    }
    const base = d.slug ? slugify(d.slug) : d.name!;
    const slug = uniqueSlug(base, taken);
    taken.add(slug);
    position += 1;
    const p: AdminProduct = {
      id: ctx.newId(),
      name: d.name!,
      slug,
      previousSlugs: [],
      price: d.price!,
      categoryId: catId(row.category),
      stock: d.stock === undefined ? null : d.stock,
      active: d.active ?? true,
      images: d.images ?? [],
      options: d.options ?? [],
      specs: [],
      position,
      updatedAt: iso,
      createdAt: iso,
    };
    if (d.compareAtPrice !== undefined) p.compareAtPrice = d.compareAtPrice;
    for (const f of ['description', 'subtitle', 'sku', 'badge'] as const) if (d[f]) p[f] = d[f];
    out.push(p);
  }
  return out;
}

// ---------- Plantilla de ejemplo ----------

export function templateCsv(): string {
  const header = ['nombre', 'precio', 'precio anterior', 'stock', 'categoría', 'descripción', 'sku', 'etiqueta', 'visible', 'imágenes', 'opciones'];
  const rows = [
    ['Camiseta básica', '12,50', '15', '30', 'Ropa > Camisetas', 'Algodón suave, corte regular.', 'CAM-001', 'Nuevo', 'sí', 'https://ejemplo.com/foto1.webp', 'Talla: S|M|L; Color: Negro=#111111|Arena=#D9C7A8'],
    ['Taza de cerámica', '8', '', '', 'Hogar', 'Taza de 350 ml apta para microondas.', 'TAZ-010', '', 'sí', '', ''],
  ];
  return '﻿' + toCsv([header, ...rows], ';');
}
