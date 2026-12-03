/**
 * Piezas puras del asistente (con tests): validar el chat que llega del navegador, armar la petición a Gemini,
 * leer su respuesta y limitar la frecuencia. El endpoint (pages/api/assistant.ts) solo las junta.
 */

export const MAX_TURNS = 10;
export const MAX_CHARS = 500;
export const DEFAULT_MODEL = 'gemini-2.5-flash';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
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
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[];
  generationConfig: { temperature: number; maxOutputTokens: number };
}

/** Une turnos seguidos del mismo rol (Gemini pide que se alternen). */
export function buildGeminiRequest(systemPrompt: string, turns: ChatTurn[]): GeminiRequest {
  const contents: GeminiRequest['contents'] = [];
  for (const t of turns) {
    const role = t.role === 'user' ? 'user' : 'model';
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts[0]!.text += `\n${t.content}`;
    else contents.push({ role, parts: [{ text: t.content }] });
  }
  return {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents,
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
