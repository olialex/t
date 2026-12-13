import { writable } from 'svelte/store';

/**
 * TEMA DEL PANEL: claro, oscuro o automático (el del dispositivo). Se recuerda en este navegador.
 * El atributo data-theme de <html> lo lee admin.css; «auto» lo quita y manda el dispositivo.
 */
export type Theme = 'auto' | 'light' | 'dark';
export const THEME_KEY = 'listo_admin_theme';

export function normalizeTheme(v: unknown): Theme {
  return v === 'light' || v === 'dark' ? v : 'auto';
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Root = { setAttribute(k: string, v: string): void; removeAttribute(k: string): void };

export function readTheme(storage?: Store | null): Theme {
  try { return normalizeTheme((storage ?? localStorage).getItem(THEME_KEY)); } catch { return 'auto'; }
}

export function applyTheme(t: Theme, root?: Root | null) {
  const r = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!r) return;
  if (t === 'auto') r.removeAttribute('data-theme');
  else r.setAttribute('data-theme', t);
}

export const theme = writable<Theme>('auto');

/** Al abrir el panel: lee lo guardado y lo aplica. */
export function initTheme() {
  const t = readTheme();
  theme.set(t);
  applyTheme(t);
}

export function setTheme(t: Theme, storage?: Store | null, root?: Root | null) {
  const v = normalizeTheme(t);
  theme.set(v);
  applyTheme(v, root);
  try { (storage ?? localStorage).setItem(THEME_KEY, v); } catch { /* sin almacenamiento: vale solo esta visita */ }
}

/** Script que va en <head> para pintar con el tema correcto desde el primer instante (sin parpadeo). */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;
