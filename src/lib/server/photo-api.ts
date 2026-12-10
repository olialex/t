import { bearerToken } from './tenants-api.ts';
import {
  PHOTO_LIMITS, buildExtractionPrompt, checkQuota, parseExtraction, validatePhotoRequest,
  type AiPlan, type ExtractedProduct, type PhotoInput,
} from '../ai/product-photo.ts';

/**
 * ENDPOINT «PRODUCTO DESDE FOTOS» (lógica, con tests). Solo el dueño de la tienda.
 * Orden: sesión → datos válidos → dueño → plan de IA y cupo del mes → Gemini (análisis) → anotar consumo.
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
}

export type PhotoResult =
  | { status: 200; body: { ok: true; product: ExtractedProduct; warnings: string[]; left: { scans: number } } }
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
  const q = checkQuota(plan, used);
  if (!q.ok) return fail(q.code === 'quota' ? 429 : 403, q.error, q.code);

  const prompt = buildExtractionPrompt(req.categories, req.hint, req.current, {
    hasPhotos: req.photos.length > 0,
    overwrite: req.overwrite,
  });

  let rawText: string;
  try {
    rawText = await ai.extract(prompt, req.photos);
  } catch (err) {
    const e = err as { statusCode?: number; message?: string };
    return fail(typeof e?.statusCode === 'number' && e.statusCode >= 400 ? e.statusCode : 502, e?.message || 'La IA no pudo analizar el producto ahora.');
  }

  const product = parseExtraction(rawText, req.categories);
  if (!product) return fail(422, 'No pude completar datos útiles con esa información. Añade más detalles o una foto más clara.');

  try {
    await db.bump(req.tenantId, 0);
  } catch (e) {
    console.error('[product-photo] no se pudo anotar el consumo', e); // el consumo es secundario: no se pierde el resultado
  }
  const lim = PHOTO_LIMITS[plan];
  return {
    status: 200,
    body: { ok: true, product, warnings: [], left: { scans: Math.max(0, lim.scans - used.scans - 1) } },
  };
}
