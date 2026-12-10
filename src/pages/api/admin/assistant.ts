import type { APIRoute } from 'astro';
import { resolveAdminGeminiModel } from '../../../lib/ai/admin-assistant.ts';
import { createLimiter } from '../../../lib/ai/gemini.ts';
import { allEnv, readEnv } from '../../../lib/env.ts';
import { createAdminAiDb, handleAdminAssistantRequest } from '../../../lib/server/admin-assistant-api.ts';
import { GeminiUpstreamError, generateAdminAssistantReply } from '../../../lib/server/gemini-client.ts';
import { apiJson, readJsonBody } from '../../../lib/server/http.ts';

/**
 * COPILOTO IA PRIVADO DEL ADMINISTRADOR
 * - GET  /api/admin/assistant -> { configured }
 * - POST /api/admin/assistant -> reportes, PDF/CSV y propuestas de cambios (con confirmación previa en UI)
 */
export const prerender = false;

const MAX_BODY_BYTES = 3_200_000;
const allow = createLimiter(40, 10 * 60_000);

export const GET: APIRoute = ({ locals }) =>
  apiJson({ configured: !!allEnv(locals).GEMINI_API_KEY?.trim() });

export const POST: APIRoute = async ({ request, locals, clientAddress }) => {
  const e = allEnv(locals);
  const apiKey = e.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return apiJson(
      { ok: false, error: 'not_configured', message: 'La IA aún no está conectada (falta GEMINI_API_KEY en el servidor).' },
      503,
    );
  }

  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > MAX_BODY_BYTES) {
    return apiJson({ ok: false, error: 'payload_too_large', message: 'El archivo o consulta pesa demasiado.' }, 413);
  }

  const parsed = await readJsonBody(request, { requireJsonContentType: true });
  if (!parsed.ok) return parsed.response;

  const url = readEnv('PUBLIC_SUPABASE_URL', locals);
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', locals);
  const db = url && serviceKey ? createAdminAiDb(url, serviceKey) : null;
  const model = resolveAdminGeminiModel(e.GEMINI_ADMIN_MODEL || e.GEMINI_MODEL);

  let ip = '';
  try { ip = clientAddress; } catch { /* pruebas locales */ }
  const clientIp =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    ip;

  try {
    const result = await handleAdminAssistantRequest({
      db,
      ai: {
        generate: ({ systemPrompt, turns }) =>
          generateAdminAssistantReply({ apiKey, model, systemPrompt, turns }),
      },
      authorization: request.headers.get('authorization'),
      body: parsed.data,
      allowRate: allow,
      clientIp,
    });
    return apiJson(result.body, result.status);
  } catch (error) {
    console.error('[admin-assistant] fallo:', error);
    if (error instanceof GeminiUpstreamError) {
      return apiJson(
        { ok: false, error: error.statusCode === 429 ? 'rate_limit' : 'upstream', message: error.message },
        error.statusCode,
      );
    }
    return apiJson({ ok: false, error: 'upstream', message: 'No se pudo procesar tu consulta con la IA.' }, 502);
  }
};
