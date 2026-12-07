import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentConfig, type Schema } from '@google/genai';
import {
  parseStructuredAssistantReply,
  toGeminiContents,
  type ChatTurn,
  type ParsedAssistantReply,
} from '../ai/gemini.ts';

/**
 * Cliente oficial de Gemini para servidor (@google/genai).
 * Usa salida JSON estructurada (`responseSchema`) para devolver respuesta cálida,
 * hasta 4 IDs reales de productos recomendados y hasta 3 acciones de recorrido por la tienda.
 */

export interface AssistantReplyOptions {
  apiKey: string;
  model: string;
  systemPrompt: string;
  turns: ChatTurn[];
}

export interface AssistantGenerationResult extends ParsedAssistantReply {
  tokensIn: number;
  tokensOut: number;
}

export class GeminiUpstreamError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'GeminiUpstreamError';
    this.statusCode = statusCode;
  }
}

const ASSISTANT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Respuesta breve, cercana y cálida en español como asesor de ventas (máximo 4 frases).',
    },
    productIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'De 0 a 4 IDs exactos de productos disponibles del catálogo que encajan con la petición.',
    },
    actions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: {
            type: Type.STRING,
            description: 'Texto corto y claro para el botón (ej. "Ver Novedades", "Ir a Hogar", "Ver ofertas").',
          },
          kind: {
            type: Type.STRING,
            enum: ['collection', 'category', 'offers', 'collections', 'catalog'],
            description: 'Tipo de destino dentro de la tienda.',
          },
          target: {
            type: Type.STRING,
            description: 'Slug exacto de colección (si kind=collection) o id exacto de categoría (si kind=category).',
          },
          query: {
            type: Type.STRING,
            description: 'Búsqueda opcional para filtrar el catálogo cuando kind=catalog.',
          },
        },
        required: ['label', 'kind'],
      },
      description: 'De 0 a 3 botones para guiar al cliente por la tienda.',
    },
  },
  required: ['reply', 'productIds', 'actions'],
};

function extractHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { status?: unknown; statusCode?: unknown; code?: unknown; cause?: { status?: unknown } };
  const raw = e.status ?? e.statusCode ?? e.cause?.status ?? e.code;
  if (typeof raw === 'number' && raw >= 400 && raw < 600) return raw;
  const msg = err instanceof Error ? err.message : '';
  const match = /\b(400|401|403|404|429|500|502|503|504)\b/.exec(msg);
  return match ? Number(match[1]) : undefined;
}

function isTransientError(status: number | undefined, err: unknown): boolean {
  if (status !== undefined) return status >= 500;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes('timeout') || msg.includes('econnreset') || msg.includes('fetch failed') || msg.includes('network');
}

function mapErrorToUserMessage(status: number | undefined): { httpStatus: number; message: string } {
  if (status === 429) return { httpStatus: 429, message: 'El asistente está ocupado. Inténtalo en un momento.' };
  if (status === 401 || status === 403) return { httpStatus: 502, message: 'La clave de IA no tiene permisos o es inválida.' };
  if (status === 404) return { httpStatus: 502, message: 'El modelo de IA configurado no está disponible.' };
  if (status === 400) return { httpStatus: 502, message: 'No se pudo procesar la consulta en este momento.' };
  return { httpStatus: 502, message: 'El asistente no pudo responder ahora.' };
}

export async function generateAssistantReply({
  apiKey,
  model,
  systemPrompt,
  turns,
}: AssistantReplyOptions): Promise<AssistantGenerationResult> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const config: GenerateContentConfig = {
    systemInstruction: systemPrompt,
    responseMimeType: 'application/json',
    responseSchema: ASSISTANT_RESPONSE_SCHEMA,
  };

  if (model.includes('flash-lite')) {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
  }

  const contents = toGeminiContents(turns);
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config,
      });
      const parsed = parseStructuredAssistantReply(response.text ?? '');
      return {
        ...parsed,
        tokensIn: Number(response.usageMetadata?.promptTokenCount) || 0,
        tokensOut: Number(response.usageMetadata?.candidatesTokenCount) || 0,
      };
    } catch (err) {
      lastError = err;
      const status = extractHttpStatus(err);
      if (attempt === 0 && isTransientError(status, err)) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      const mapped = mapErrorToUserMessage(status);
      throw new GeminiUpstreamError(mapped.httpStatus, mapped.message);
    }
  }

  throw lastError;
}

// ---------- Producto desde fotos ----------

import { Modality } from '@google/genai';
import type { PhotoInput } from '../ai/product-photo.ts';

const EXTRACT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING }, subtitle: { type: Type.STRING }, description: { type: Type.STRING },
    seoTitle: { type: Type.STRING }, seoDescription: { type: Type.STRING },
    brand: { type: Type.STRING }, model: { type: Type.STRING },
    categoryId: { type: Type.STRING },
    price: { type: Type.NUMBER, nullable: true },
    options: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, values: { type: Type.ARRAY, items: { type: Type.STRING } }, colors: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { label: { type: Type.STRING }, hex: { type: Type.STRING } }, required: ['label', 'hex'] } } }, required: ['name', 'values'] } },
    specs: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { label: { type: Type.STRING }, value: { type: Type.STRING } }, required: ['label', 'value'] } },
    missing: { type: Type.ARRAY, items: { type: Type.STRING } },
    confidence: { type: Type.NUMBER },
  },
  required: ['name', 'subtitle', 'description', 'seoTitle', 'seoDescription', 'categoryId', 'options', 'specs', 'missing', 'confidence'],
};

const asError = (err: unknown) => {
  const status = extractHttpStatus(err);
  const m = mapErrorToUserMessage(status);
  return new GeminiUpstreamError(m.httpStatus, status === 429 ? 'La IA está ocupada. Inténtalo en un momento.' : status === 400 ? 'La IA no pudo procesar esas fotos. Prueba con otras más claras.' : m.message);
};

/** Lee las fotos y devuelve el JSON crudo (se valida aparte con parseExtraction). */
export async function extractProductFromPhotos(o: { apiKey: string; model: string; prompt: string; photos: PhotoInput[] }): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const ai = new GoogleGenAI({ apiKey: o.apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
  const parts = [{ text: o.prompt }, ...o.photos.map((p) => ({ inlineData: { mimeType: p.mime, data: p.data } }))];
  try {
    const res = await ai.models.generateContent({
      model: o.model,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json', responseSchema: EXTRACT_SCHEMA, temperature: 0.6 },
    });
    return { text: res.text ?? '', tokensIn: Number(res.usageMetadata?.promptTokenCount) || 0, tokensOut: Number(res.usageMetadata?.candidatesTokenCount) || 0 };
  } catch (err) {
    throw asError(err);
  }
}

/** Pide la foto principal en fondo blanco. Devuelve null si el modelo no entregó imagen. */
export async function whitenProductPhoto(o: { apiKey: string; model: string; prompt: string; photo: PhotoInput }): Promise<PhotoInput | null> {
  const ai = new GoogleGenAI({ apiKey: o.apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
  try {
    const res = await ai.models.generateContent({
      model: o.model,
      contents: [{ role: 'user', parts: [{ text: o.prompt }, { inlineData: { mimeType: o.photo.mime, data: o.photo.data } }] }],
      config: { responseModalities: [Modality.IMAGE] },
    });
    for (const part of res.candidates?.[0]?.content?.parts ?? []) {
      const d = part.inlineData;
      if (d?.data && d.mimeType && /^image\/(png|jpeg|webp)$/.test(d.mimeType)) return { mime: d.mimeType, data: d.data };
    }
    return null;
  } catch (err) {
    throw asError(err);
  }
}
