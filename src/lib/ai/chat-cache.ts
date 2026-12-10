/**
 * Caché de historial de chat en navegador (2 horas exactas por defecto) y preferencias locales.
 * TypeScript puro para probar expiración, límites y limpieza con node:test.
 */

export const CHAT_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas (7.200.000 ms)
export const MAX_CACHED_MESSAGES = 40;

export interface CacheStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

interface CacheEnvelope<T> {
  v: 1;
  savedAt: number;
  messages: T[];
}

export const storefrontChatCacheKey = (storeSlug: string): string =>
  `listo.ai.chat.${storeSlug || 'demo'}`;

export const adminChatCacheKey = (storeSlug: string): string =>
  `listo.admin.ai.chat.${storeSlug || 'demo'}`;

export const adminConfirmSkipKey = (storeSlug: string): string =>
  `listo.admin.ai.skipConfirm.${storeSlug || 'demo'}`;

export function clearChatCache(
  storage: CacheStorageLike | null | undefined,
  key: string,
): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(key);
    } else {
      storage.setItem(key, '');
    }
  } catch {
    /* modo privado o almacenamiento bloqueado */
  }
}

export function readChatCache<T>(
  storage: CacheStorageLike | null | undefined,
  key: string,
  now = Date.now(),
  ttlMs = CHAT_CACHE_TTL_MS,
): T[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      !Array.isArray(parsed.messages)
    ) {
      clearChatCache(storage, key);
      return [];
    }
    const age = now - parsed.savedAt;
    if (age < 0 || age >= ttlMs) {
      clearChatCache(storage, key);
      return [];
    }
    return parsed.messages.slice(-MAX_CACHED_MESSAGES);
  } catch {
    clearChatCache(storage, key);
    return [];
  }
}

export function writeChatCache<T>(
  storage: CacheStorageLike | null | undefined,
  key: string,
  messages: T[],
  now = Date.now(),
  maxMessages = MAX_CACHED_MESSAGES,
): void {
  if (!storage) return;
  if (!Array.isArray(messages) || messages.length === 0) {
    clearChatCache(storage, key);
    return;
  }
  const envelope: CacheEnvelope<T> = {
    v: 1,
    savedAt: now,
    messages: messages.slice(-maxMessages),
  };
  try {
    storage.setItem(key, JSON.stringify(envelope));
  } catch {
    /* si supera cuota del navegador, reintentar con los últimos mensajes */
    try {
      const compact: CacheEnvelope<T> = {
        v: 1,
        savedAt: now,
        messages: messages.slice(-Math.min(12, maxMessages)),
      };
      storage.setItem(key, JSON.stringify(compact));
    } catch {
      /* sin espacio disponible */
    }
  }
}

export function readSkipConfirm(
  storage: CacheStorageLike | null | undefined,
  key: string,
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeSkipConfirm(
  storage: CacheStorageLike | null | undefined,
  key: string,
  skip: boolean,
): void {
  if (!storage) return;
  try {
    if (skip) storage.setItem(key, '1');
    else clearChatCache(storage, key);
  } catch {
    /* ignorar errores de almacenamiento */
  }
}
