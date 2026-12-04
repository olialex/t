import type { APIRoute } from 'astro';
import { handleProductPhoto } from '../../lib/server/photo-api.ts';
import { createPhotoDb } from '../../lib/server/supabase-admin.ts';
import { extractProductFromPhotos, whitenProductPhoto } from '../../lib/server/gemini-client.ts';
import { resolveGeminiModel } from '../../lib/ai/gemini.ts';
import { allEnv, readEnv } from '../../lib/env.ts';
import { apiJson, readJsonBody } from '../../lib/server/http.ts';

/**
 * PRODUCTO DESDE FOTOS (Gemini). Solo el dueño, solo con plan de IA, con cupo mensual.
 *  - Lee etiqueta/producto y devuelve datos para rellenar el editor (nada se publica solo).
 *  - Plan «pro» de IA: además deja la foto principal en fondo blanco.
 * Claves: GEMINI_API_KEY (obligatoria). Opcionales: GEMINI_MODEL (lectura), GEMINI_IMAGE_MODEL (foto; por defecto gemini-2.5-flash-image).
 */
export const prerender = false;

const MAX_BODY = 7_000_000; // 3 fotos de ~1,5 MB en base64 + margen
const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image';

export const POST: APIRoute = async ({ request, locals }) => {
  const e = allEnv(locals);
  const url = readEnv('PUBLIC_SUPABASE_URL', locals);
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', locals);
  const apiKey = e.GEMINI_API_KEY?.trim();
  if (!apiKey) return apiJson({ ok: false, error: 'La IA aún no está conectada (falta GEMINI_API_KEY).' }, 503);
  if (!url || !serviceKey) return apiJson({ ok: false, error: 'El servidor no está configurado todavía (falta la clave de servicio).' }, 503);

  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) return apiJson({ ok: false, error: 'Las fotos pesan demasiado. Usa fotos más pequeñas.' }, 413);
  const parsed = await readJsonBody(request, { requireJsonContentType: true });
  if (!parsed.ok) return parsed.response;

  const model = resolveGeminiModel(e.GEMINI_MODEL);
  const imageModel = (e.GEMINI_IMAGE_MODEL ?? '').trim() || DEFAULT_IMAGE_MODEL;
  try {
    const result = await handleProductPhoto(
      createPhotoDb(url, serviceKey),
      {
        extract: async (prompt, photos) => (await extractProductFromPhotos({ apiKey, model, prompt, photos })).text,
        whiten: (prompt, photo) => whitenProductPhoto({ apiKey, model: imageModel, prompt, photo }),
      },
      request.headers.get('authorization'),
      parsed.data,
    );
    return apiJson(result.body, result.status);
  } catch (error) {
    console.error('[product-from-photo] error inesperado:', error);
    return apiJson({ ok: false, error: 'Error del servidor. Inténtalo de nuevo.' }, 500);
  }
};
