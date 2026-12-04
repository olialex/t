import { bearerToken } from './tenants-api.ts';
import {
  PHOTO_LIMITS, WHITE_BG_PROMPT, buildExtractionPrompt, checkQuota, parseExtraction, validatePhotoRequest,
  type AiPlan, type ExtractedProduct, type PhotoInput,
} from '../ai/product-photo.ts';

/**
 * ENDPOINT «PRODUCTO DESDE FOTOS» (lógica, con tests). Solo el dueño de la tienda.
 * Orden: sesión → datos válidos → dueño → plan de IA y cupo del mes → Gemini (datos y, si toca, foto) → anotar consumo.
 */

export interface PhotoDb {
  userFromToken(token: string): Promise<{ id: string } | null>;
  isTenantAdmin(userId: string, tenantId: string): Promise<boolean>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  aiPlan(tenantId: string): Promise<AiPlan>;
  usage(tenantId: string): Promise<{ scans: number; images: number }>;
  bump(tenantId: string, images: number): Promise<void>;
}

export interface PhotoAi {
  extract(prompt: string, photos: PhotoInput[]): Promise<string>;
  whiten(prompt: string, photo: PhotoInput): Promise<PhotoInput | null>;
}

export type PhotoResult =
  | { status: 200; body: { ok: true; product: ExtractedProduct; image: PhotoInput | null; warnings: string[]; left: { scans: number; images: number } } }
  | { status: number; body: { ok: false; error: string; code?: string } };

const fail = (status: number, error: string, code?: string): PhotoResult => ({ status, body: { ok: false, error, ...(code ? { code } : {}) } });

export async function handleProductPhoto(db: PhotoDb, ai: PhotoAi, authorization: string | null | undefined, body: unknown): Promise<PhotoResult> {
  const token = bearerToken(authorization);
  const user = token ? await db.userFromToken(token) : null;
  if (!user) return fail(401, 'Tu sesión expiró. Inicia sesión otra vez.');

  const v = validatePhotoRequest(body);
  if (!v.ok) return fail(422, v.error);
  const req = v.value;
  if (!(await db.isTenantAdmin(user.id, req.tenantId)) && !(await db.isPlatformAdmin(user.id))) return fail(403, 'Solo el dueño de la tienda puede usar la IA de productos.');

  const plan = await db.aiPlan(req.tenantId);
  const used = await db.usage(req.tenantId);
  const q = checkQuota(plan, used, req.cleanBackground);
  if (!q.ok) return fail(q.code === 'quota' ? 429 : 403, q.error, q.code);

  const warnings: string[] = [];
  if (req.cleanBackground && !q.image) warnings.push('La foto con fondo blanco no está disponible en tu plan o ya usaste el cupo del mes; se leyeron solo los datos.');

  // Datos y foto en paralelo: la foto puede fallar sin perder los datos.
  const [dataRes, imageRes] = await Promise.allSettled([
    ai.extract(buildExtractionPrompt(req.categories, req.hint), req.photos),
    q.image ? ai.whiten(WHITE_BG_PROMPT, req.photos[0]!) : Promise.resolve(null),
  ]);

  if (dataRes.status === 'rejected') {
    const e = dataRes.reason as { statusCode?: number; message?: string };
    return fail(typeof e?.statusCode === 'number' && e.statusCode >= 400 ? e.statusCode : 502, e?.message || 'La IA no pudo leer las fotos ahora.');
  }
  const product = parseExtraction(dataRes.value, req.categories);
  if (!product) return fail(422, 'No pude reconocer un producto en las fotos. Prueba con una foto más cercana y con buena luz.');

  let image: PhotoInput | null = null;
  if (imageRes.status === 'fulfilled') {
    image = imageRes.value;
    if (q.image && !image) warnings.push('La IA no devolvió la foto con fondo blanco. Puedes usar la original.');
  } else if (q.image) {
    warnings.push('No se pudo generar la foto con fondo blanco. Puedes usar la original.');
  }

  try {
    await db.bump(req.tenantId, image ? 1 : 0);
  } catch (e) {
    console.error('[product-photo] no se pudo anotar el consumo', e); // el consumo es secundario: no se pierde el resultado
  }
  const lim = PHOTO_LIMITS[plan];
  return {
    status: 200,
    body: { ok: true, product, image, warnings, left: { scans: Math.max(0, lim.scans - used.scans - 1), images: Math.max(0, lim.images - used.images - (image ? 1 : 0)) } },
  };
}
