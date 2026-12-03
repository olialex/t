import type { APIRoute } from 'astro';
import { getStorefront } from '../../lib/data/index.ts';
import { buildAssistantPrompt } from '../../lib/assistant.ts';
import { DEFAULT_MODEL, buildGeminiRequest, createLimiter, geminiUrl, parseGeminiResponse, sanitizeTurns } from '../../lib/ai/gemini.ts';

/**
 * ASISTENTE DE LA TIENDA (chat con Gemini).
 *  - La clave NO va en el navegador ni en el panel: es un secreto del servidor (GEMINI_API_KEY en .dev.vars y en Cloudflare).
 *  - Solo responde si la tienda tiene el asistente activado (y plan Premium: lo filtra la lectura de la tienda).
 *  - GET  /api/assistant  -> { configured } (para que el panel muestre si la clave está puesta)
 *  - POST /api/assistant  -> { ok, text }
 */
export const prerender = false;

type Env = Record<string, string | undefined>;
const env = (locals: unknown): Env => {
  const runtime = (locals as { runtime?: { env?: Env } } | undefined)?.runtime?.env ?? {};
  return { ...(import.meta.env as Env), ...runtime };
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const allow = createLimiter(20, 10 * 60_000); // 20 mensajes cada 10 min por persona y tienda
const promptCache = new Map<string, { at: number; prompt: string; name: string }>();
const PROMPT_TTL = 60_000;

export const GET: APIRoute = ({ locals }) => json({ configured: !!env(locals).GEMINI_API_KEY });

export const POST: APIRoute = async ({ request, locals, clientAddress }) => {
  const e = env(locals);
  const apiKey = e.GEMINI_API_KEY;
  if (!apiKey) return json({ ok: false, error: 'not_configured', message: 'El asistente aún no está conectado.' }, 503);

  let body: { store?: unknown; messages?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'bad_request', message: 'Solicitud inválida.' }, 400);
  }
  const slug = typeof body.store === 'string' ? body.store.slice(0, 60) : '';
  const turns = sanitizeTurns(body.messages);
  if (!slug || !turns) return json({ ok: false, error: 'bad_request', message: 'Escribe tu pregunta.' }, 400);

  let ip = '';
  try { ip = clientAddress; } catch { /* sin dirección (pruebas locales) */ }
  if (!allow(`${slug}|${request.headers.get('cf-connecting-ip') ?? ip}`)) {
    return json({ ok: false, error: 'rate_limit', message: 'Has enviado muchos mensajes seguidos. Espera unos minutos.' }, 429);
  }

  // Instrucciones = lo que configuró el comercio + el catálogo real (se guardan 60 s para no leer todo en cada mensaje).
  let cached = promptCache.get(slug);
  if (!cached || Date.now() - cached.at > PROMPT_TTL) {
    const store = await getStorefront(slug);
    if (!store || !store.config.assistant.enabled) return json({ ok: false, error: 'disabled', message: 'El asistente no está disponible en esta tienda.' }, 404);
    cached = { at: Date.now(), prompt: buildAssistantPrompt(store.config, store.categories, store.products), name: store.config.assistant.name };
    promptCache.set(slug, cached);
    if (promptCache.size > 200) promptCache.clear();
  }

  try {
    const res = await fetch(geminiUrl(e.GEMINI_MODEL || DEFAULT_MODEL), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(buildGeminiRequest(cached.prompt, turns)),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.error('[assistant] Gemini respondió', res.status, (await res.text()).slice(0, 300));
      const message = res.status === 429 ? 'El asistente está ocupado. Inténtalo en un momento.' : 'El asistente no pudo responder ahora.';
      return json({ ok: false, error: 'upstream', message }, 502);
    }
    const out = parseGeminiResponse(await res.json());
    if (out.empty) return json({ ok: true, text: 'No pude responder eso. ¿Quieres escribirle a la tienda por WhatsApp?' });
    void logUsage(e, slug, out.tokensIn, out.tokensOut);
    return json({ ok: true, text: out.text });
  } catch (error) {
    console.error('[assistant] fallo', error);
    return json({ ok: false, error: 'upstream', message: 'El asistente no pudo responder ahora.' }, 502);
  }
};

/** Suma el consumo del mes (tabla ai_usage). Es opcional: si no hay clave de servicio, simplemente no se anota. */
async function logUsage(e: Env, slug: string, tokensIn: number, tokensOut: number) {
  const url = e.PUBLIC_SUPABASE_URL;
  const service = e.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return;
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: t } = await db.from('tenants').select('id').eq('slug', slug).maybeSingle();
    if (t) await db.rpc('ai_bump_usage', { p_tenant: t.id, p_audience: 'customer', p_in: tokensIn, p_out: tokensOut });
  } catch (error) {
    console.error('[assistant] no se pudo anotar el consumo', error);
  }
}
