import type { APIRoute } from 'astro';
import { handleTeamAction } from '../../lib/server/team-api.ts';
import { createTeamDb } from '../../lib/server/supabase-admin.ts';

/**
 * API DEL EQUIPO (solo servidor): listar, añadir, quitar empleados y restablecer su contraseña.
 * Solo el dueño de la tienda (o el superadmin). Ver lib/server/team-api.ts.
 */
export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function secret(locals: unknown, name: string): string | undefined {
  const runtime = (locals as { runtime?: { env?: Record<string, string | undefined> } } | undefined)?.runtime?.env;
  return runtime?.[name] ?? (import.meta.env as Record<string, string | undefined>)[name];
}

export const POST: APIRoute = async ({ request, locals }) => {
  const url = secret(locals, 'PUBLIC_SUPABASE_URL');
  const serviceKey = secret(locals, 'SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    console.error('[team] faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    return json({ ok: false, error: 'El servidor no está configurado todavía (falta la clave de servicio).' }, 503);
  }
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return json({ ok: false, error: 'Formato no válido.' }, 415);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'JSON inválido.' }, 400);
  }
  try {
    const result = await handleTeamAction(createTeamDb(url, serviceKey), request.headers.get('authorization'), body);
    return json(result.body, result.status);
  } catch (error) {
    console.error('[team] error inesperado:', error);
    return json({ ok: false, error: 'Error del servidor. Inténtalo de nuevo.' }, 500);
  }
};
