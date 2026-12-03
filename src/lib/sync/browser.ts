import { RepoError } from '../../admin/repo.ts';
import type { Outbox, QueuedAction, Verdict } from './outbox.ts';

/**
 * Conecta una cola con el navegador:
 *  - online/offline: pausa y reanuda el envío
 *  - al ocultar la pestaña: envía lo pendiente
 *  - al cerrar la página con cambios sin enviar: pide confirmación
 * Devuelve la función que lo desconecta todo. En Node (pruebas) no hace nada.
 */
export function attachBrowser(box: Outbox): () => void {
  if (typeof window === 'undefined') return () => {};
  const on = () => box.setOnline(true);
  const off = () => box.setOnline(false);
  const hide = () => { if (document.visibilityState === 'hidden') void box.flush(); };
  const warn = (e: BeforeUnloadEvent) => {
    if (box.pending.length > 0) { e.preventDefault(); e.returnValue = ''; }
  };
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  window.addEventListener('beforeunload', warn);
  document.addEventListener('visibilitychange', hide);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) box.setOnline(false);
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
    window.removeEventListener('beforeunload', warn);
    document.removeEventListener('visibilitychange', hide);
  };
}

/** Sin internet o servidor caído: se reintenta. Rechazo del servidor: se descarta. Error desconocido: pocos reintentos. */
export function classifyRepoError(error: unknown, action: QueuedAction): Verdict {
  if (error instanceof RepoError) return error.code === 'network' ? 'retry' : 'drop';
  return action.tries >= 4 ? 'drop' : 'retry';
}

export function browserStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
