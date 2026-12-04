import type { APIRoute } from 'astro';
import { handleTeamAction } from '../../lib/server/team-api.ts';
import { createTeamDb } from '../../lib/server/supabase-admin.ts';
import { readEnv } from '../../lib/env.ts';
import { apiJson, readJsonBody } from '../../lib/server/http.ts';

/**
 * API DEL EQUIPO (solo servidor): listar, añadir, quitar empleados y restablecer su contraseña.
 * Solo el dueño de la tienda (o el superadmin). Ver lib/server/team-api.ts.
 */
export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const url = readEnv('PUBLIC_SUPABASE_URL', locals);
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', locals);
  if (!url || !serviceKey) {
    console.error('[team] faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    return apiJson({ ok: false, error: 'El servidor no está configurado todavía (falta la clave de servicio).' }, 503);
  }
  const parsed = await readJsonBody(request, { requireJsonContentType: true });
  if (!parsed.ok) return parsed.response;
  try {
    const result = await handleTeamAction(createTeamDb(url, serviceKey), request.headers.get('authorization'), parsed.data);
    return apiJson(result.body, result.status);
  } catch (error) {
    console.error('[team] error inesperado:', error);
    return apiJson({ ok: false, error: 'Error del servidor. Inténtalo de nuevo.' }, 500);
  }
};
