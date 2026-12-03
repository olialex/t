import type { APIRoute } from 'astro';
import { handleSuperAction } from '../../../lib/server/tenants-api.ts';
import { createSuperDb } from '../../../lib/server/supabase-admin.ts';

/**
 * API DEL SUPERADMIN (solo servidor): crear tienda y restablecer la contraseña del dueño.
 * Lo demás (cambiar plan, suspender…) lo hace el panel directo con Supabase, protegido por RLS.
 *
 * Secretos: en Cloudflare se leen de `locals.runtime.env`; en local, del archivo `.dev.vars`
 * (con platformProxy activo) o de `.env`.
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
    console.error('[super] faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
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
    const result = await handleSuperAction(createSuperDb(url, serviceKey), request.headers.get('authorization'), body);
    return json(result.body, result.status);
  } catch (error) {
    console.error('[super] error inesperado:', error);
    return json({ ok: false, error: 'Error del servidor. Inténtalo de nuevo.' }, 500);
  }
};
