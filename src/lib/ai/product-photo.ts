/**
 * PRODUCTO DESDE FOTOS (piezas puras, con tests).
 * La persona sube 1–3 fotos del producto (y de su etiqueta); Gemini lee la etiqueta y devuelve datos; opcionalmente
 * deja la foto principal en fondo blanco tipo catálogo. Nada se publica solo: todo cae en el editor para revisarlo.
 *
 * Regla de oro: la IA solo rellena lo que SE VE en las fotos. Lo que no está (talla, color si no es claro, precio…) queda
 * vacío para que lo complete la persona; nunca se inventa.
 */

import { cleanSpecs, mergeSpecs, normalizeHex, type Spec } from '../product-props.ts';

export const MAX_PHOTOS = 3;
/** Tamaño máximo de cada foto ya reducida en el navegador (base64 ≈ 4/3 del binario). */
export const MAX_PHOTO_BYTES = 1_500_000;
export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AiPlan = 'off' | 'basic' | 'pro';

/** Límites por mes y tienda. basic: solo lectura de etiquetas · pro: además fondo blanco. */
export const PHOTO_LIMITS: Record<AiPlan, { scans: number; images: number }> = {
  off: { scans: 0, images: 0 },
  basic: { scans: 100, images: 0 },
  pro: { scans: 300, images: 100 },
};

export interface PhotoInput { mime: string; data: string }

export interface CategoryRef { id: string; name: string }

export interface PhotoRequest {
  tenantId: string;
  photos: PhotoInput[];
  hint: string;
  cleanBackground: boolean;
  categories: CategoryRef[];
}

const UUID = /^[0-9a-f-]{32,36}$/i;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Valida lo que llega del navegador. Devuelve la petición limpia o un mensaje para la persona. */
export function validatePhotoRequest(body: unknown): { ok: true; value: PhotoRequest } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof b.tenantId !== 'string' || !UUID.test(b.tenantId)) return { ok: false, error: 'Tienda no válida.' };
  if (!Array.isArray(b.photos) || b.photos.length === 0) return { ok: false, error: 'Añade al menos una foto.' };
  if (b.photos.length > MAX_PHOTOS) return { ok: false, error: `Máximo ${MAX_PHOTOS} fotos por producto.` };
  const photos: PhotoInput[] = [];
  for (const p of b.photos) {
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
  return { ok: true, value: { tenantId: b.tenantId, photos, hint, cleanBackground: b.cleanBackground === true, categories } };
}

/** ¿Puede esta tienda hacerlo ahora? (plan de IA y cupo del mes). */
export function checkQuota(
  plan: AiPlan,
  used: { scans: number; images: number },
  wantImage: boolean,
): { ok: true; image: boolean } | { ok: false; error: string; code: 'ai_off' | 'quota' } {
  const lim = PHOTO_LIMITS[plan] ?? PHOTO_LIMITS.off;
  if (lim.scans === 0) return { ok: false, code: 'ai_off', error: 'Tu plan no incluye la IA para productos. Pídele al administrador de la plataforma que la active.' };
  if (used.scans >= lim.scans) return { ok: false, code: 'quota', error: `Llegaste al límite de ${lim.scans} productos con IA este mes. Se renueva el día 1.` };
  // Sin cupo o sin plan para la foto de fondo blanco: igual se leen los datos, solo se omite la foto.
  const image = wantImage && lim.images > 0 && used.images < lim.images;
  return { ok: true, image };
}

// ---------- Datos que se piden a Gemini ----------

export interface ExtractedProduct {
  name: string;
  subtitle: string;
  /** Texto de venta: 2 párrafos cortos separados por línea en blanco. */
  description: string;
  /** Título para Google (≤ 60) y descripción para Google (≤ 155). */
  seoTitle: string;
  seoDescription: string;
  brand: string;
  model: string;
  categoryId: string;
  /** Opciones visibles en las fotos/etiqueta (talla, color, capacidad…). Vacío si no se ven. */
  options: { name: string; values: string[]; /** Color (#RRGGBB) de cada valor, solo para opciones de color. */ hex?: Record<string, string> }[];
  /** Propiedades fijas que SE VEN en las fotos o la etiqueta (material, medidas, composición…). */
  specs: Spec[];
  /** Precio solo si está IMPRESO en la etiqueta (en USD). null si no aparece. */
  price: number | null;
  /** Qué no se pudo leer, en lenguaje de la persona («talla», «precio»…). */
  missing: string[];
  /** 0–1: qué tan seguro está de la etiqueta. */
  confidence: number;
}

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Como `s`, pero conserva los párrafos (línea en blanco entre ellos). */
const paras = (v: unknown, max: number) => (typeof v === 'string'
  ? v.replace(/\r/g, '').split(/\n\s*\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3).join('\n\n').slice(0, max)
  : '');

export function buildExtractionPrompt(categories: CategoryRef[], hint: string): string {
  const cats = categories.length ? categories.map((c) => `- ${c.id}: ${c.name}`).join('\n') : '(sin categorías)';
  return [
    'Eres el vendedor estrella de una tienda en Venezuela y cargas productos al catálogo. Mira las fotos (producto y/o etiqueta) y completa la ficha.',
    'HECHOS: solo afirma datos que se vean o se lean en las fotos (marca, modelo, material, medidas, capacidad, color, talla, precio). Si no se ven, no los inventes ni los insinúes; anótalos en "missing".',
    'TEXTO DE VENTA: puedes (y debes) escribir con gancho. Describe lo que se ve con calidez: cómo luce, cómo se sentiría usarlo, para quién o para qué ocasión sirve. Eso es narrativa; lo que no puedes inventar son datos técnicos, garantías, ofertas ni stock.',
    'Ropa genérica o sin marca es normal: descríbela por lo que se ve (prenda, color, corte, estilo) y deja marca/modelo vacíos.',
    '- "name": nombre comercial corto y claro (producto + marca/modelo si existen). Sin mayúsculas sostenidas ni emojis.',
    '- "subtitle": una frase corta (máx. 80 caracteres) que invite, ej. el beneficio principal.',
    '- "description": 2 párrafos cortos separados por una línea en blanco (60–110 palabras en total). Primer párrafo: gancho cercano que haga imaginar el producto. Segundo: para quién/cuándo es ideal y los datos reales que se ven. Tono de vendedor considerado: honesto, amable, sin presionar, sin exagerar ni frases vacías; hablas de "tú".',
    '- "seoTitle": título para Google, máx. 60 caracteres, con el producto y su rasgo clave (sin el nombre de la tienda).',
    '- "seoDescription": descripción para Google, máx. 155 caracteres, clara y con motivo para hacer clic.',
    '- "price": solo si hay un precio impreso en la etiqueta; número en dólares. Si no, null.',
    '- "categoryId": elige UN id exacto de la lista, o cadena vacía si ninguna encaja.',
    '- "options": talla, color, capacidad, sabor… solo si se ven o se leen. Para una opción de color, en "colors" da el color real de cada valor como [{label, hex}] con hex #RRGGBB tomado de lo que se ve; para otras opciones deja "colors" vacío.',
    '- "specs": propiedades fijas del producto como pares nombre/valor cortos (ej. Material: Algodón 100%, Medidas: 30 x 20 cm, Capacidad: 500 ml, Cuidado: Lavar a 30 °C). Entre 2 y 8, solo las que se ven o se leen en las fotos o la etiqueta; si no hay datos reales, devuelve una lista vacía. No repitas aquí lo que ya es una opción (talla, color) ni inventes garantías, origen ni medidas.',
    '- El código/SKU lo pone el personal: no lo incluyas.',
    `Categorías disponibles:\n${cats}`,
    hint ? `Indicación de la persona (úsala como contexto, pero las fotos mandan): ${hint}` : '',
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
      const values = [...new Set((Array.isArray(x.values) ? x.values : []).map((v) => s(v, 30)).filter(Boolean))].slice(0, 12);
      const hex: Record<string, string> = {};
      for (const c of Array.isArray(x.colors) ? x.colors : []) {
        const cc = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
        const label = s(cc.label, 30);
        const h = normalizeHex(cc.hex);
        // Solo colores de valores que existen en la opción (la IA no agrega valores nuevos por esta vía).
        if (h && values.includes(label)) hex[label] = h;
      }
      return { name: s(x.name, 30), values, ...(Object.keys(hex).length ? { hex } : {}) };
    })
    .filter((o) => o.name && o.values.length);
  const priceNum = typeof r.price === 'number' ? r.price : typeof r.price === 'string' ? Number(r.price.replace(',', '.')) : NaN;
  const conf = typeof r.confidence === 'number' ? r.confidence : 0;
  const catId = s(r.categoryId, 80);
  const out: ExtractedProduct = {
    name: s(r.name, 120),
    subtitle: s(r.subtitle, 100),
    description: paras(r.description, 1000),
    seoTitle: s(r.seoTitle, 70),
    seoDescription: s(r.seoDescription, 170),
    brand: s(r.brand, 60),
    model: s(r.model, 60),
    categoryId: ids.has(catId) ? catId : '',
    options,
    specs: cleanSpecs(Array.isArray(r.specs) ? r.specs.map((p) => {
      const x = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return { label: x.label ?? x.name, value: x.value };
    }) : []).slice(0, 8),
    price: Number.isFinite(priceNum) && priceNum > 0 && priceNum < 1_000_000 ? Math.round(priceNum * 100) / 100 : null,
    missing: (Array.isArray(r.missing) ? r.missing : []).map((m) => s(m, 40)).filter(Boolean).slice(0, 10),
    confidence: Math.min(1, Math.max(0, conf)),
  };
  // Sin nombre ni descripción no hay nada útil que rellenar.
  return out.name || out.description ? out : null;
}

/** Prompt para dejar la foto principal con fondo blanco SIN cambiar el producto. */
export const WHITE_BG_PROMPT = [
  'Edita esta foto de producto para un catálogo de tienda online.',
  'Deja el producto centrado sobre un fondo blanco puro (#FFFFFF) con una sombra suave y natural debajo, iluminación pareja, formato cuadrado.',
  'MUY IMPORTANTE: el producto debe quedar IDÉNTICO: misma forma, mismos colores, mismos logos, textos, estampados y detalles.',
  'No añadas ni quites piezas, no cambies el color, no inventes texto ni logos, no retoques la etiqueta. Quita solo el fondo y los objetos que no sean el producto.',
].join(' ');

export interface SeoPatch { title?: string; description?: string; [k: string]: unknown }

export interface DraftPatch {
  name?: string; subtitle?: string; description?: string; categoryId?: string;
  price?: number; options?: { name: string; values: { label: string; hex?: string }[] }[]; specs?: Spec[]; seo?: SeoPatch;
}

/**
 * Convierte lo extraído en cambios para el borrador del producto.
 * Por defecto NO pisa lo que la persona ya escribió (solo campos vacíos); con `overwrite` reemplaza texto, categoría y opciones.
 * El código (SKU) nunca se toca: lo gestiona el personal. El precio solo cambia si estaba impreso en la etiqueta.
 */
export function mergeIntoDraft(
  current: { name: string; subtitle?: string; description?: string; categoryId: string; price: number; options: { name: string; values: unknown[] }[]; specs?: Spec[]; seo?: SeoPatch },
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
    put('options', ex.options.map((o) => ({ name: o.name, values: o.values.map((label) => (o.hex?.[label] ? { label, hex: o.hex[label]! } : { label })) })), ex.options.some((o) => o.hex) ? 'opciones (con colores)' : 'opciones');
  }
  if (ex.specs.length) {
    const cur = current.specs ?? [];
    // Sin overwrite no se pisa nada: se agregan solo las propiedades cuyo nombre aún no existe. Con overwrite se reemplazan todas.
    const next = overwrite ? ex.specs : mergeSpecs(cur, ex.specs);
    if (overwrite || next.length > cleanSpecs(cur).length) put('specs', next, 'propiedades');
  }
  const seo: SeoPatch = { ...(current.seo ?? {}) };
  let seoFilled = false;
  if (can(current.seo?.title, ex.seoTitle)) { seo.title = ex.seoTitle; seoFilled = true; }
  if (can(current.seo?.description, ex.seoDescription)) { seo.description = ex.seoDescription; seoFilled = true; }
  if (seoFilled) put('seo', seo, 'SEO (título y descripción para Google)');
  return { patch, filled };
}
