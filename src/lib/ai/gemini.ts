import type { Category, Product } from '../../types.ts';
import type { ResolvedCollection } from '../collections.ts';
import { categorySlug, descendantIds, isOnSale, normalizeText } from '../filters.ts';
import { makeUrls } from '../urls.ts';

/**
 * Piezas puras del asistente (con tests): validar el chat que llega del navegador, armar la petición a Gemini,
 * leer su respuesta, resolver tarjetas/acciones reales y limitar la frecuencia. El endpoint (pages/api/assistant.ts) solo las junta.
 */

export const MAX_TURNS = 10;
export const MAX_CHARS = 500;
export const MAX_RECOMMENDED_PRODUCTS = 4;
export const MAX_FUNNEL_ACTIONS = 3;
export const DEFAULT_MODEL = 'gemini-3.1-flash-lite';

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-2.5-flash-lite-preview-06-17',
]);

const MODEL_ALIASES: Record<string, string> = {
  'gemini-3.5-flash-lite': DEFAULT_MODEL,
  '3.5-flash-lite': DEFAULT_MODEL,
};

/**
 * Resuelve el identificador de modelo de Gemini para el servidor:
 * - Si viene vacío, inválido o deprecado, usa DEFAULT_MODEL ('gemini-3.1-flash-lite').
 * - Alias 'gemini-3.5-flash-lite' -> 'gemini-3.1-flash-lite' (modelo Flash Lite activo).
 */
export function resolveGeminiModel(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/^models\//i, '').toLowerCase();
  if (!cleaned || !/^[a-z0-9.\-]{3,60}$/.test(cleaned)) return DEFAULT_MODEL;
  if (MODEL_ALIASES[cleaned]) return MODEL_ALIASES[cleaned];
  if (DEPRECATED_MODELS.has(cleaned)) return DEFAULT_MODEL;
  return cleaned;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type AssistantActionKind = 'collection' | 'category' | 'offers' | 'collections' | 'catalog';

export interface RawAssistantAction {
  label: string;
  kind: AssistantActionKind;
  target?: string;
  query?: string;
}

export interface AssistantAction {
  label: string;
  kind: AssistantActionKind;
  href: string;
  categoryId?: string;
  query?: string;
}

export interface ParsedAssistantReply {
  text: string;
  productIds: string[];
  actions: RawAssistantAction[];
  empty: boolean;
}

export interface AssistantResponsePayload {
  text: string;
  products: Product[];
  actions: AssistantAction[];
}

export interface GeminiContentPart {
  role: 'user' | 'model';
  parts: { text: string }[];
}

/**
 * Deja solo mensajes válidos: roles conocidos, texto limpio y corto, los últimos MAX_TURNS, y que el último sea del cliente.
 * Devuelve null si no hay nada que responder.
 */
export function sanitizeTurns(raw: unknown): ChatTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ChatTurn[] = [];
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue;
    const { role, content } = t as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    // eslint-disable-next-line no-control-regex
    const text = content.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, MAX_CHARS);
    if (text) turns.push({ role, content: text });
  }
  const last = turns.slice(-MAX_TURNS);
  while (last.length && last[0]!.role !== 'user') last.shift(); // Gemini exige empezar con el cliente
  if (!last.length || last[last.length - 1]!.role !== 'user') return null;
  return last;
}

export interface GeminiRequest {
  system_instruction: { parts: { text: string }[] };
  contents: GeminiContentPart[];
  generationConfig: { temperature: number; maxOutputTokens: number };
}

/** Une turnos seguidos del mismo rol (Gemini pide que se alternen). */
export function toGeminiContents(turns: ChatTurn[]): GeminiContentPart[] {
  const contents: GeminiContentPart[] = [];
  for (const t of turns) {
    const role = t.role === 'user' ? 'user' : 'model';
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts[0]!.text += `\n${t.content}`;
    else contents.push({ role, parts: [{ text: t.content }] });
  }
  return contents;
}

/** Arma el cuerpo REST equivalente (mantenido para compatibilidad y pruebas). */
export function buildGeminiRequest(systemPrompt: string, turns: ChatTurn[]): GeminiRequest {
  return {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: toGeminiContents(turns),
    generationConfig: { temperature: 0.4, maxOutputTokens: 400 },
  };
}

export interface GeminiResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
  /** Gemini no quiso responder (filtro de seguridad) o no devolvió texto. */
  empty: boolean;
}

export function parseGeminiResponse(json: unknown): GeminiResult {
  const j = (json ?? {}) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
  return {
    text,
    tokensIn: Number(j.usageMetadata?.promptTokenCount) || 0,
    tokensOut: Number(j.usageMetadata?.candidatesTokenCount) || 0,
    empty: !text,
  };
}

const VALID_KINDS = new Set<string>(['collection', 'category', 'offers', 'collections', 'catalog']);

/** Interpreta la respuesta JSON estructurada de Gemini (con respaldo seguro si llega texto plano). */
export function parseStructuredAssistantReply(rawText: string): ParsedAssistantReply {
  const trimmed = rawText.trim();
  if (!trimmed) return { text: '', productIds: [], actions: [], empty: true };
  try {
    const obj = JSON.parse(trimmed) as {
      reply?: unknown;
      productIds?: unknown;
      actions?: unknown;
    };
    if (obj && typeof obj === 'object' && typeof obj.reply === 'string') {
      const text = obj.reply.trim();
      const productIds = Array.isArray(obj.productIds)
        ? obj.productIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim())
        : [];
      const actions: RawAssistantAction[] = Array.isArray(obj.actions)
        ? obj.actions
            .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
            .filter((a) => typeof a.label === 'string' && typeof a.kind === 'string' && VALID_KINDS.has(a.kind))
            .map((a) => ({
              label: String(a.label).trim().slice(0, 48),
              kind: a.kind as AssistantActionKind,
              target: typeof a.target === 'string' ? a.target.trim().slice(0, 80) : undefined,
              query: typeof a.query === 'string' ? a.query.trim().slice(0, 80) : undefined,
            }))
            .filter((a) => a.label.length > 0)
        : [];
      return { text, productIds, actions, empty: !text };
    }
  } catch {
    /* Si el modelo devolvió texto plano fuera de JSON, lo mostramos igual sin romper el chat. */
  }
  return { text: trimmed, productIds: [], actions: [], empty: false };
}

/**
 * Cruza los IDs y destinos sugeridos por Gemini contra el catálogo REAL de la tienda:
 *  - Nunca devuelve productos inexistentes (máximo MAX_RECOMMENDED_PRODUCTS).
 *  - Nunca construye enlaces rotos o a colecciones/categorías ocultas (máximo MAX_FUNNEL_ACTIONS).
 */
export function resolveAssistantPayload(
  parsed: Pick<ParsedAssistantReply, 'text' | 'productIds' | 'actions'>,
  store: {
    products: Product[];
    categories: Category[];
    collections: ResolvedCollection[];
    base: string;
  },
): AssistantResponsePayload {
  const urls = makeUrls(store.base);
  const byId = new Map(store.products.map((p) => [p.id, p]));
  const products: Product[] = [];
  const seenProd = new Set<string>();

  for (const id of parsed.productIds) {
    if (products.length >= MAX_RECOMMENDED_PRODUCTS) break;
    const p = byId.get(id);
    if (!p || seenProd.has(p.id)) continue;
    seenProd.add(p.id);
    products.push(p);
  }

  const hasOffers = store.products.some(isOnSale);
  const actions: AssistantAction[] = [];
  const seenHref = new Set<string>();

  const pushAction = (a: AssistantAction) => {
    if (actions.length >= MAX_FUNNEL_ACTIONS || seenHref.has(a.href)) return;
    seenHref.add(a.href);
    actions.push(a);
  };

  for (const raw of parsed.actions) {
    if (actions.length >= MAX_FUNNEL_ACTIONS) break;
    const targetNorm = normalizeText(raw.target);

    if (raw.kind === 'collection') {
      const col = store.collections.find(
        (c) =>
          c.slug === raw.target ||
          c.id === raw.target ||
          (targetNorm && normalizeText(c.title) === targetNorm),
      );
      if (col) {
        pushAction({ label: raw.label || col.title, kind: 'collection', href: urls.collection(col.slug) });
      }
      continue;
    }

    if (raw.kind === 'category') {
      const cat = store.categories.find(
        (c) =>
          c.id === raw.target ||
          c.slug === raw.target ||
          (targetNorm && normalizeText(c.name) === targetNorm),
      );
      if (cat) {
        const ids = descendantIds(store.categories, cat.id);
        if (store.products.some((p) => ids.has(p.categoryId))) {
          pushAction({
            label: raw.label || `Ver ${cat.name}`,
            kind: 'category',
            href: urls.category(categorySlug(cat)),
            categoryId: cat.id,
          });
        }
      }
      continue;
    }

    if (raw.kind === 'offers') {
      if (hasOffers) {
        pushAction({
          label: raw.label || 'Ver ofertas',
          kind: 'offers',
          href: urls.catalog({ categoria: 'offers' }),
          categoryId: 'offers',
        });
      } else {
        pushAction({
          label: 'Explorar catálogo',
          kind: 'catalog',
          href: urls.catalog(),
        });
      }
      continue;
    }

    if (raw.kind === 'collections') {
      if (store.collections.length > 0) {
        pushAction({
          label: raw.label || 'Ver colecciones',
          kind: 'collections',
          href: urls.collections(),
        });
      }
      continue;
    }

    if (raw.kind === 'catalog') {
      const q = raw.query?.trim() || undefined;
      pushAction({
        label: raw.label || (q ? `Buscar "${q}"` : 'Ver catálogo'),
        kind: 'catalog',
        href: urls.catalog(q ? { q } : undefined),
        query: q,
      });
    }
  }

  return { text: parsed.text, products, actions };
}

export function geminiUrl(model: string): string {
  const safe = /^[a-z0-9.\-]{3,60}$/i.test(model) ? model : DEFAULT_MODEL;
  return `https://generativelanguage.googleapis.com/v1beta/models/${safe}:generateContent`;
}

/** Límite simple por clave (IP + tienda): `max` mensajes cada `windowMs`. Vive en memoria del servidor (mejor esfuerzo). */
export function createLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    return true;
  };
}
