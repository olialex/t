import type { APIRoute } from 'astro';
import type { Category, Product } from '../../types.ts';
import { getStorefront } from '../../lib/data/index.ts';
import { buildAssistantPrompt } from '../../lib/assistant.ts';
import { homeShelves, resolveCollections, type ResolvedCollection } from '../../lib/collections.ts';
import { createLimiter, resolveAssistantPayload, resolveGeminiModel, sanitizeTurns } from '../../lib/ai/gemini.ts';
import { GeminiUpstreamError, generateAssistantReply } from '../../lib/server/gemini-client.ts';
import { allEnv, type EnvRecord } from '../../lib/env.ts';
import { storeBase } from '../../lib/urls.ts';
import { apiJson, readJsonBody } from '../../lib/server/http.ts';

/**
 * ASISTENTE DE LA TIENDA (asesor de ventas interactivo con Gemini).
 *  - La clave NO va en el navegador ni en el panel: es un secreto del servidor (GEMINI_API_KEY).
 *  - Solo responde si la tienda tiene el asistente activado (y plan Premium: lo filtra la lectura de la tienda).
 *  - GET  /api/assistant  -> { configured }
 *  - POST /api/assistant  -> { ok, text, products, actions }
 */
export const prerender = false;

interface CachedStoreContext {
  at: number;
  prompt: string;
  products: Product[];
  categories: Category[];
  collections: ResolvedCollection[];
  base: string;
}

const allow = createLimiter(20, 10 * 60_000); // 20 mensajes cada 10 min por persona y tienda
const promptCache = new Map<string, CachedStoreContext>();
const PROMPT_TTL = 60_000;

export const GET: APIRoute = ({ locals }) => apiJson({ configured: !!allEnv(locals).GEMINI_API_KEY?.trim() });

export const POST: APIRoute = async ({ request, locals, clientAddress }) => {
  const e = allEnv(locals);
  const apiKey = e.GEMINI_API_KEY?.trim();
  if (!apiKey) return apiJson({ ok: false, error: 'not_configured', message: 'El asistente aún no está conectado.' }, 503);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = (parsed.data && typeof parsed.data === 'object' ? parsed.data : {}) as { store?: unknown; messages?: unknown };

  const slug = typeof body.store === 'string' ? body.store.slice(0, 60) : '';
  const turns = sanitizeTurns(body.messages);
  if (!slug || !turns) return apiJson({ ok: false, error: 'bad_request', message: 'Escribe tu pregunta.' }, 400);

  let ip = '';
  try { ip = clientAddress; } catch { /* sin dirección (pruebas locales) */ }
  const clientIp = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ip;
  if (!allow(`${slug}|${clientIp}`)) {
    return apiJson({ ok: false, error: 'rate_limit', message: 'Has enviado muchos mensajes seguidos. Espera unos minutos.' }, 429);
  }

  let cached = promptCache.get(slug);
  if (!cached || Date.now() - cached.at > PROMPT_TTL) {
    const store = await getStorefront(slug);
    if (!store || !store.config.assistant.enabled) {
      return apiJson({ ok: false, error: 'disabled', message: 'El asistente no está disponible en esta tienda.' }, 404);
    }
    const resolved = resolveCollections(
      {
        collections: store.collections,
        products: store.products,
        config: { home: store.config.home, merchandising: store.config.merchandising },
      },
      new Date(),
    );
    const collections = homeShelves(resolved, store.config.home, 12);
    cached = {
      at: Date.now(),
      prompt: buildAssistantPrompt(store.config, store.categories, store.products, collections),
      products: store.products,
      categories: store.categories,
      collections,
      base: storeBase(store.config.slug),
    };
    promptCache.delete(slug);
    promptCache.set(slug, cached);
    if (promptCache.size > 200) {
      const oldest = promptCache.keys().next().value;
      if (oldest !== undefined) promptCache.delete(oldest);
    }
  }

  try {
    const model = resolveGeminiModel(e.GEMINI_MODEL);
    const out = await generateAssistantReply({
      apiKey,
      model,
      systemPrompt: cached.prompt,
      turns,
    });
    if (out.empty) {
      return apiJson({
        ok: true,
        text: 'No pude responder eso. ¿Quieres escribirle a la tienda por WhatsApp?',
        products: [],
        actions: [],
      });
    }
    const payload = resolveAssistantPayload(out, cached);
    void logUsage(e, slug, out.tokensIn, out.tokensOut);
    return apiJson({
      ok: true,
      text: payload.text,
      products: payload.products,
      actions: payload.actions,
    });
  } catch (error) {
    console.error('[assistant] fallo', error);
    if (error instanceof GeminiUpstreamError) {
      return apiJson({ ok: false, error: error.statusCode === 429 ? 'rate_limit' : 'upstream', message: error.message }, error.statusCode);
    }
    return apiJson({ ok: false, error: 'upstream', message: 'El asistente no pudo responder ahora.' }, 502);
  }
};

/** Suma el consumo del mes (tabla ai_usage). Es opcional: si no hay clave de servicio, simplemente no se anota. */
async function logUsage(e: EnvRecord, slug: string, tokensIn: number, tokensOut: number) {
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
