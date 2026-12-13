/**
 * ASISTENTE IA DE PRODUCTO (piezas puras, con tests).
 * La persona puede partir de 1–3 fotos (producto/etiqueta), de fotos ya cargadas en la ficha,
 * o directamente de los datos ya escritos en el editor (título, descripción, indicación…).
 * Gemini completa nombre, subtítulo, descripción, categoría, opciones, especificaciones, SEO y alt de fotos.
 * Nada se publica solo: todo cae en el editor.
 *
 * Regla de oro: el código/SKU nunca se modifica y el precio nunca se inventa (solo se conserva si ya venía
 * o si aparece impreso en una etiqueta o indicación explícita).
 */

export const MAX_PHOTOS = 3;
/** Tamaño máximo de cada foto ya reducida en el navegador (base64 ≈ 4/3 del binario). */
export const MAX_PHOTO_BYTES = 1_500_000;
export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AiPlan = 'off' | 'basic' | 'pro';

/** Límites por mes y tienda para análisis y redacción de fichas con IA. */
/** «Sin límite» en la práctica (el plan Pro no tiene tope de IA). */
export const UNLIMITED_SCANS = 1_000_000;
export const PHOTO_LIMITS: Record<AiPlan, { scans: number; images: number }> = {
  off: { scans: 0, images: 0 },
  basic: { scans: 100, images: 0 },
  pro: { scans: UNLIMITED_SCANS, images: 0 },
};

export interface PhotoInput { mime: string; data: string }

export interface CategoryRef { id: string; name: string }

export interface CurrentProductContext {
  name?: string;
  subtitle?: string;
  description?: string;
  categoryId?: string;
  categoryName?: string;
  price?: number | null;
  compareAtPrice?: number | null;
  options?: { name: string; values: string[] }[];
  specs?: { label: string; value: string }[];
  seoTitle?: string;
  seoDescription?: string;
}

export interface PhotoRequest {
  tenantId: string;
  photos: PhotoInput[];
  hint: string;
  overwrite: boolean;
  categories: CategoryRef[];
  current?: CurrentProductContext;
}

const UUID = /^[0-9a-f-]{32,36}$/i;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Como `s`, pero conserva los párrafos (línea en blanco entre ellos). */
const paras = (v: unknown, max: number) => (typeof v === 'string'
  ? v.replace(/\r/g, '').split(/\n\s*\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3).join('\n\n').slice(0, max)
  : '');

/** ¿Hay suficiente texto cargado en el borrador como para que la IA pueda completar el resto? */
export function hasCurrentContext(c?: CurrentProductContext | null): boolean {
  if (!c) return false;
  if (
    (c.name ?? '').trim() ||
    (c.subtitle ?? '').trim() ||
    (c.description ?? '').trim() ||
    (c.seoTitle ?? '').trim() ||
    (c.seoDescription ?? '').trim()
  ) {
    return true;
  }
  if (typeof c.price === 'number' && Number.isFinite(c.price) && c.price > 0) return true;
  if (c.options?.some((o) => o.name.trim() || o.values.length > 0)) return true;
  if (c.specs?.some((sp) => sp.label.trim() && sp.value.trim())) return true;
  return false;
}

function sanitizeCurrentContext(raw: unknown): CurrentProductContext | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const options = Array.isArray(r.options)
    ? r.options.slice(0, 6).map((o) => {
        const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
        const values = (Array.isArray(x.values) ? x.values : [])
          .map((v) => (typeof v === 'string' ? s(v, 30) : v && typeof v === 'object' ? s((v as Record<string, unknown>).label, 30) : ''))
          .filter(Boolean);
        return { name: s(x.name, 40), values: [...new Set(values)].slice(0, 12) };
      }).filter((o) => o.name || o.values.length)
    : [];
  const specs = Array.isArray(r.specs)
    ? r.specs.slice(0, 12).map((sp) => {
        const x = (sp && typeof sp === 'object' ? sp : {}) as Record<string, unknown>;
        return { label: s(x.label, 40), value: s(x.value, 80) };
      }).filter((sp) => sp.label && sp.value)
    : [];
  const pNum = typeof r.price === 'number' ? r.price : NaN;
  const cpNum = typeof r.compareAtPrice === 'number' ? r.compareAtPrice : NaN;

  const ctx: CurrentProductContext = {
    ...(s(r.name, 140) ? { name: s(r.name, 140) } : {}),
    ...(s(r.subtitle, 120) ? { subtitle: s(r.subtitle, 120) } : {}),
    ...(paras(r.description, 1200) ? { description: paras(r.description, 1200) } : {}),
    ...(s(r.categoryId, 80) ? { categoryId: s(r.categoryId, 80) } : {}),
    ...(s(r.categoryName, 80) ? { categoryName: s(r.categoryName, 80) } : {}),
    ...(Number.isFinite(pNum) && pNum > 0 && pNum < 1_000_000 ? { price: Math.round(pNum * 100) / 100 } : {}),
    ...(Number.isFinite(cpNum) && cpNum > 0 && cpNum < 1_000_000 ? { compareAtPrice: Math.round(cpNum * 100) / 100 } : {}),
    ...(options.length ? { options } : {}),
    ...(specs.length ? { specs } : {}),
    ...(s(r.seoTitle, 80) ? { seoTitle: s(r.seoTitle, 80) } : {}),
    ...(s(r.seoDescription, 180) ? { seoDescription: s(r.seoDescription, 180) } : {}),
  };
  return Object.keys(ctx).length ? ctx : undefined;
}

/** Valida lo que llega del navegador. Acepta fotos, datos ya cargados o ambos. */
export function validatePhotoRequest(body: unknown): { ok: true; value: PhotoRequest } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof b.tenantId !== 'string' || !UUID.test(b.tenantId)) return { ok: false, error: 'Tienda no válida.' };
  const rawPhotos = Array.isArray(b.photos) ? b.photos : [];
  if (rawPhotos.length > MAX_PHOTOS) return { ok: false, error: `Máximo ${MAX_PHOTOS} fotos por producto.` };
  const photos: PhotoInput[] = [];
  for (const p of rawPhotos) {
    const r = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const mime = typeof r.mime === 'string' ? r.mime : '';
    const data = typeof r.data === 'string' ? r.data : '';
    if (!(ALLOWED_MIME as readonly string[]).includes(mime)) return { ok: false, error: 'Solo se aceptan fotos JPG, PNG o WebP.' };
    if (!data || !B64.test(data)) return { ok: false, error: 'Una de las fotos no se pudo leer.' };
    if (data.length > MAX_PHOTO_BYTES * 1.4) return { ok: false, error: 'Una foto pesa demasiado. Prueba con una más pequeña.' };
    photos.push({ mime, data });
  }
  const categories: CategoryRef[] = [];
  if (Array.isArray(b.categories)) {
    for (const c of b.categories.slice(0, 200)) {
      const r = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      if (typeof r.id === 'string' && typeof r.name === 'string' && r.id && r.name) categories.push({ id: r.id.slice(0, 80), name: r.name.slice(0, 80) });
    }
  }
  const hint = typeof b.hint === 'string' ? b.hint.trim().slice(0, 300) : '';
  const current = sanitizeCurrentContext(b.current);
  if (photos.length === 0 && !hint && !hasCurrentContext(current)) {
    return { ok: false, error: 'Añade al menos una foto o escribe el título o descripción del producto.' };
  }
  return {
    ok: true,
    value: {
      tenantId: b.tenantId,
      photos,
      hint,
      overwrite: b.overwrite === true,
      categories,
      ...(current ? { current } : {}),
    },
  };
}

/** ¿Puede esta tienda hacerlo ahora? (plan de IA y cupo del mes). */
export function checkQuota(
  plan: AiPlan,
  used: { scans: number; images: number },
): { ok: true } | { ok: false; error: string; code: 'ai_off' | 'quota' } {
  const lim = PHOTO_LIMITS[plan] ?? PHOTO_LIMITS.off;
  if (lim.scans === 0) return { ok: false, code: 'ai_off', error: 'Tu plan no incluye la IA para productos. Pídele al administrador de la plataforma que la active.' };
  if (used.scans >= lim.scans) return { ok: false, code: 'quota', error: `Llegaste al límite de ${lim.scans} productos con IA este mes. Se renueva el día 1.` };
  return { ok: true };
}

// ---------- Control de duplicados al subir fotos ----------

export function fileSignature(file: { name: string; size: number; lastModified?: number }): string {
  return `${file.name.trim().toLowerCase()}::${file.size}::${file.lastModified ?? 0}`;
}

export function dedupeFiles<T extends { name: string; size: number; lastModified?: number }>(
  existing: T[],
  incoming: T[],
  max: number,
): { next: T[]; added: number; skippedDuplicates: number; truncated: boolean } {
  const seen = new Set(existing.map(fileSignature));
  const next = [...existing];
  let added = 0;
  let skippedDuplicates = 0;
  let truncated = false;
  for (const file of incoming) {
    const sig = fileSignature(file);
    if (seen.has(sig)) {
      skippedDuplicates += 1;
      continue;
    }
    if (next.length >= max) {
      truncated = true;
      break;
    }
    seen.add(sig);
    next.push(file);
    added += 1;
  }
  return { next, added, skippedDuplicates, truncated };
}

/** Filtra imágenes recién subidas evitando duplicados respecto a las existentes y dentro del mismo lote. */
export function dedupeAddedImages<T extends { src: string }>(existing: T[], added: T[]): T[] {
  const seen = new Set(existing.map((x) => x.src));
  const out: T[] = [];
  for (const item of added) {
    if (!item.src || seen.has(item.src)) continue;
    seen.add(item.src);
    out.push(item);
  }
  return out;
}

// ---------- Datos que se piden a Gemini ----------

export interface ExtractedSpec { label: string; value: string }

export interface ExtractedProduct {
  name: string;
  subtitle: string;
  /** Texto de venta: 2 párrafos cortos separados por línea en blanco. */
  description: string;
  /** Título para Google (≤ 60) y descripción para Google (≤ 155). */
  seoTitle: string;
  seoDescription: string;
  /** Texto alternativo descriptivo para las imágenes del producto. */
  imageAlt?: string;
  brand: string;
  model: string;
  categoryId: string;
  /** Opciones visibles en las fotos/etiqueta o mencionadas en el texto (talla, color, capacidad…). */
  options: { name: string; values: string[] }[];
  /** Ficha técnica breve (Material, Capacidad, Potencia, Medidas…). */
  specs?: ExtractedSpec[];
  /** Precio solo si está IMPRESO en la etiqueta o indicado explícitamente (en USD). null si no aparece. */
  price: number | null;
  /** Qué no se pudo saber o conviene revisar («talla», «precio»…). */
  missing: string[];
  /** 0–1: qué tan seguro está de la información. */
  confidence: number;
}

function formatCurrentContextForPrompt(current: CurrentProductContext, categories: CategoryRef[]): string {
  const catName = current.categoryName || categories.find((c) => c.id === current.categoryId)?.name || '';
  const lines: string[] = [];
  if (current.name) lines.push(`- Nombre actual: ${current.name}`);
  if (current.subtitle) lines.push(`- Subtítulo actual: ${current.subtitle}`);
  if (current.description) lines.push(`- Descripción actual: ${current.description}`);
  if (catName) lines.push(`- Categoría actual: ${catName}`);
  if (typeof current.price === 'number' && current.price > 0) lines.push(`- Precio actual: $${current.price}`);
  if (typeof current.compareAtPrice === 'number' && current.compareAtPrice > 0) lines.push(`- Precio anterior (oferta): $${current.compareAtPrice}`);
  if (current.options?.length) {
    lines.push(`- Opciones actuales: ${current.options.map((o) => `${o.name}: ${o.values.join(', ')}`).join(' | ')}`);
  }
  if (current.specs?.length) {
    lines.push(`- Especificaciones actuales: ${current.specs.map((sp) => `${sp.label}: ${sp.value}`).join(' | ')}`);
  }
  if (current.seoTitle) lines.push(`- Título SEO actual: ${current.seoTitle}`);
  if (current.seoDescription) lines.push(`- Descripción SEO actual: ${current.seoDescription}`);
  return lines.join('\n');
}

export function buildExtractionPrompt(
  categories: CategoryRef[],
  hint: string,
  current?: CurrentProductContext,
  opts?: { hasPhotos?: boolean; overwrite?: boolean },
): string {
  const cats = categories.length ? categories.map((c) => `- ${c.id}: ${c.name}`).join('\n') : '(sin categorías)';
  const currentBlock = current ? formatCurrentContextForPrompt(current, categories) : '';
  const hasPhotos = opts?.hasPhotos !== false;
  const overwrite = opts?.overwrite === true;

  return [
    hasPhotos
      ? 'Eres el vendedor estrella y especialista de catálogo de una tienda en Venezuela. Analiza las fotos (producto y/o etiqueta) junto con los datos ya cargados para completar o mejorar la ficha del producto.'
      : 'Eres el vendedor estrella y especialista de catálogo de una tienda en Venezuela. Usa la información ya cargada del producto y las indicaciones del comerciante para completar el resto de la ficha con coherencia y sin inventar datos falsos.',
    'HECHOS: solo afirma datos reales que se vean en las fotos, aparezcan en el texto cargado por el comerciante o sean propiedades intrínsecas inequívocas del producto descrito (marca, modelo, material, medidas, capacidad, color, talla). Si un dato clave no consta (ej. precio, talla disponible o stock), no los inventes ni los insinúes; anótalos en "missing".',
    'TEXTO DE VENTA: puedes (y debes) escribir con gancho. Describe el producto con calidez: cómo luce, cómo se sentiría usarlo, para quién o para qué ocasión sirve. Eso es narrativa; lo que no puedes inventar son datos técnicos falsos, garantías ni precios.',
    'Ropa o artículos genéricos sin marca son normales: descríbelos por su diseño, uso, material o color y deja marca/modelo vacíos.',
    '- "name": nombre comercial corto y claro (producto + marca/modelo si existen). Sin mayúsculas sostenidas ni emojis.',
    '- "subtitle": una frase corta (máx. 80 caracteres) que invite, ej. el beneficio principal.',
    '- "description": 2 párrafos cortos separados por una línea en blanco (60–110 palabras en total). Primer párrafo: gancho cercano que haga imaginar el producto. Segundo: para quién/cuándo es ideal y los datos reales clave. Tono amable y honesto en "tú", sin exageraciones vacías.',
    '- "seoTitle": título para Google, máx. 60 caracteres, con el producto y su rasgo clave (sin el nombre de la tienda).',
    '- "seoDescription": descripción para Google, máx. 155 caracteres, clara y con motivo para hacer clic.',
    '- "imageAlt": descripción breve y natural de la imagen del producto para accesibilidad y Google Imágenes (máx. 120 caracteres).',
    '- "price": solo si hay un precio impreso en una etiqueta o indicado explícitamente por la persona; número en dólares. Si no, null.',
    '- "categoryId": elige UN id exacto de la lista de categorías disponibles, o cadena vacía si ninguna encaja.',
    '- "options": talla, color, capacidad, sabor… solo si se ven en las fotos o se mencionan en los datos/indicación.',
    '- "specs": lista breve (0 a 8 pares { "label", "value" }) para la tabla de especificaciones (Material, Capacidad, Potencia, Medidas, Conectividad, Uso…). Solo datos reales.',
    '- El código/SKU lo pone el personal: no lo incluyas.',
    overwrite
      ? 'MODO EDICIÓN ACTIVO: el comerciante pidió mejorar/reescribir textos existentes manteniendo intactos los datos reales y respetando cualquier indicación.'
      : 'MODO COMPLETAR: prioriza completar lo que falta y armonizarlo con los datos que ya cargó la persona.',
    `Categorías disponibles:\n${cats}`,
    currentBlock ? `Datos ya cargados en la ficha (úsalos como base real):\n${currentBlock}` : '',
    hint ? `Indicación de la persona (úsala como contexto prioritario): ${hint}` : '',
  ].filter(Boolean).join('\n');
}

/** Lee el JSON de Gemini y deja solo datos válidos (nada de ids inventados, textos largos o números raros). */
export function parseExtraction(raw: string, categories: CategoryRef[]): ExtractedProduct | null {
  let j: unknown;
  try {
    j = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const r = j as Record<string, unknown>;
  const ids = new Set(categories.map((c) => c.id));
  const options = (Array.isArray(r.options) ? r.options : [])
    .slice(0, 4)
    .map((o) => {
      const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      const values = (Array.isArray(x.values) ? x.values : []).map((v) => s(v, 30)).filter(Boolean);
      return { name: s(x.name, 30), values: [...new Set(values)].slice(0, 12) };
    })
    .filter((o) => o.name && o.values.length);

  const seenSpecs = new Set<string>();
  const specs: ExtractedSpec[] = [];
  for (const rawSpec of (Array.isArray(r.specs) ? r.specs : []).slice(0, 10)) {
    const x = (rawSpec && typeof rawSpec === 'object' ? rawSpec : {}) as Record<string, unknown>;
    const label = s(x.label, 40);
    const value = s(x.value, 80);
    if (!label || !value) continue;
    const key = label.toLowerCase();
    if (seenSpecs.has(key)) continue;
    seenSpecs.add(key);
    specs.push({ label, value });
    if (specs.length >= 8) break;
  }

  const priceNum = typeof r.price === 'number' ? r.price : typeof r.price === 'string' ? Number(r.price.replace(',', '.')) : NaN;
  const conf = typeof r.confidence === 'number' ? r.confidence : 0;
  const catId = s(r.categoryId, 80);
  const imageAlt = s(r.imageAlt, 140);
  const out: ExtractedProduct = {
    name: s(r.name, 120),
    subtitle: s(r.subtitle, 100),
    description: paras(r.description, 1000),
    seoTitle: s(r.seoTitle, 70),
    seoDescription: s(r.seoDescription, 170),
    ...(imageAlt ? { imageAlt } : {}),
    brand: s(r.brand, 60),
    model: s(r.model, 60),
    categoryId: ids.has(catId) ? catId : '',
    options,
    ...(specs.length ? { specs } : {}),
    price: Number.isFinite(priceNum) && priceNum > 0 && priceNum < 1_000_000 ? Math.round(priceNum * 100) / 100 : null,
    missing: (Array.isArray(r.missing) ? r.missing : []).map((m) => s(m, 40)).filter(Boolean).slice(0, 10),
    confidence: Math.min(1, Math.max(0, conf)),
  };
  // Sin nombre, descripción, opciones ni especificaciones no hay nada útil que rellenar.
  return out.name || out.description || out.subtitle || out.options.length || specs.length || out.seoTitle ? out : null;
}

export interface SeoPatch { title?: string; description?: string; [k: string]: unknown }

export interface DraftPatch {
  name?: string; subtitle?: string; description?: string; categoryId?: string;
  price?: number; options?: { name: string; values: { label: string; hex?: string }[] }[];
  specs?: ExtractedSpec[]; seo?: SeoPatch; imageAlt?: string;
}

const KNOWN_COLOR_HEX: Record<string, string> = {
  negro: '#18181b',
  blanco: '#ffffff',
  gris: '#71717a',
  plata: '#d4d4d8',
  plateado: '#d4d4d8',
  rojo: '#dc2626',
  vino: '#7f1d1d',
  vinotinto: '#7f1d1d',
  azul: '#2563eb',
  'azul marino': '#1e3a8a',
  celeste: '#38bdf8',
  verde: '#16a34a',
  'verde oliva': '#4d7c0f',
  amarillo: '#eab308',
  naranja: '#ea580c',
  rosado: '#ec4899',
  rosa: '#ec4899',
  morado: '#7c3aed',
  lila: '#a78bfa',
  beige: '#d6c6b2',
  crema: '#f5efe6',
  marron: '#78350f',
  marrón: '#78350f',
  cafe: '#78350f',
  café: '#78350f',
  dorado: '#ca8a04',
};

export function colorHexForOption(optionName: string, label: string): string | undefined {
  if (!/color|tono/i.test(optionName)) return undefined;
  return KNOWN_COLOR_HEX[label.trim().toLowerCase()];
}

/**
 * Convierte lo extraído en cambios para el borrador del producto.
 * Por defecto NO pisa lo que la persona ya escribió (solo campos vacíos); con `overwrite` reemplaza texto, categoría, opciones, especificaciones y SEO.
 * El código (SKU) nunca se toca: lo gestiona el personal. El precio solo cambia si estaba impreso en la etiqueta o explícito.
 */
export function mergeIntoDraft(
  current: {
    name: string;
    subtitle?: string;
    description?: string;
    categoryId: string;
    price: number;
    options: { name: string; values: unknown[] }[];
    specs?: ExtractedSpec[];
    seo?: SeoPatch;
  },
  ex: ExtractedProduct,
  overwrite = false,
): { patch: DraftPatch; filled: string[] } {
  const patch: DraftPatch = {};
  const filled: string[] = [];
  const put = <K extends keyof DraftPatch>(k: K, v: DraftPatch[K], label: string) => { patch[k] = v; filled.push(label); };
  const can = (cur: string | undefined, v: string) => !!v && (overwrite || !(cur ?? '').trim());
  if (can(current.name, ex.name)) put('name', ex.name, 'nombre');
  if (can(current.subtitle, ex.subtitle)) put('subtitle', ex.subtitle, 'subtítulo');
  if (can(current.description, ex.description)) put('description', ex.description, 'descripción');
  if (overwrite ? !!ex.categoryId : !current.categoryId && !!ex.categoryId) put('categoryId', ex.categoryId, 'categoría');
  if (ex.price !== null && (overwrite || !(current.price > 0))) put('price', ex.price, 'precio');
  if (ex.options.length && (overwrite || current.options.length === 0)) {
    put(
      'options',
      ex.options.map((o) => ({
        name: o.name,
        values: o.values.map((label) => {
          const hex = colorHexForOption(o.name, label);
          return hex ? { label, hex } : { label };
        }),
      })),
      'opciones',
    );
  }
  if (ex.specs?.length && (overwrite || !(current.specs?.length ?? 0))) {
    put('specs', ex.specs.map((sp) => ({ label: sp.label, value: sp.value })), 'especificaciones');
  }
  const seo: SeoPatch = { ...(current.seo ?? {}) };
  let seoFilled = false;
  if (can(current.seo?.title, ex.seoTitle)) { seo.title = ex.seoTitle; seoFilled = true; }
  if (can(current.seo?.description, ex.seoDescription)) { seo.description = ex.seoDescription; seoFilled = true; }
  if (seoFilled) put('seo', seo, 'SEO (título y descripción para Google)');
  if (ex.imageAlt) patch.imageAlt = ex.imageAlt;
  return { patch, filled };
}
