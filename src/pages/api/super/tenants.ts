import type { APIRoute } from 'astro';
import { handleSuperAction } from '../../../lib/server/tenants-api.ts';
import { createSuperDb } from '../../../lib/server/supabase-admin.ts';
import { readEnv } from '../../../lib/env.ts';
import { apiJson, readJsonBody } from '../../../lib/server/http.ts';

/**
 * API DEL SUPERADMIN (solo servidor): crear tienda y restablecer la contraseña del dueño.
 * Lo demás (cambiar plan, suspender…) lo hace el panel directo con Supabase, protegido por RLS.
 */
export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const url = readEnv('PUBLIC_SUPABASE_URL', locals);
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', locals);
  if (!url || !serviceKey) {
    console.error('[super] faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    return apiJson({ ok: false, error: 'El servidor no está configurado todavía (falta la clave de servicio).' }, 503);
  }
  const parsed = await readJsonBody(request, { requireJsonContentType: true });
  if (!parsed.ok) return parsed.response;
  try {
    const result = await handleSuperAction(createSuperDb(url, serviceKey), request.headers.get('authorization'), parsed.data);
    return apiJson(result.body, result.status);
  } catch (error) {
    console.error('[super] error inesperado:', error);
    return apiJson({ ok: false, error: 'Error del servidor. Inténtalo de nuevo.' }, 500);
  }
};
