/**
 * REDES SOCIALES (sección «Sobre nosotros» y su página).
 * Lista sin límite práctico (tope de 30), cada una con icono, enlace y texto opcional.
 * El icono es el nombre de una red conocida (los dibujos viven en Icon.svelte) o `lib:<slug>` de la biblioteca SVG.
 */
import type { SocialLink } from '../types.ts';

export const MAX_SOCIALS = 30;

export interface NetworkInfo { key: string; label: string; hint: string }

export const NETWORKS: NetworkInfo[] = [
  { key: 'instagram', label: 'Instagram', hint: 'https://instagram.com/tu_tienda' },
  { key: 'facebook', label: 'Facebook', hint: 'https://facebook.com/tu_tienda' },
  { key: 'tiktok', label: 'TikTok', hint: 'https://tiktok.com/@tu_tienda' },
  { key: 'youtube', label: 'YouTube', hint: 'https://youtube.com/@tu_canal' },
  { key: 'x', label: 'X (Twitter)', hint: 'https://x.com/tu_tienda' },
  { key: 'linkedin', label: 'LinkedIn', hint: 'https://linkedin.com/company/tu_tienda' },
  { key: 'telegram', label: 'Telegram', hint: 'https://t.me/tu_tienda' },
  { key: 'whatsapp', label: 'WhatsApp', hint: 'https://wa.me/584121234567' },
  { key: 'email', label: 'Correo', hint: 'hola@tutienda.com' },
  { key: 'phone', label: 'Teléfono', hint: '+58 412 1234567' },
  { key: 'web', label: 'Sitio web', hint: 'https://tutienda.com' },
];

const BY_KEY = new Map(NETWORKS.map((n) => [n.key, n]));
export const isKnownNetwork = (k: unknown): k is string => typeof k === 'string' && BY_KEY.has(k);
export const networkLabel = (k: string) => BY_KEY.get(k)?.label ?? k;

const HOSTS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'facebook'], [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'], [/(^|\.)x\.com$|(^|\.)twitter\.com$/, 'x'], [/(^|\.)linkedin\.com$/, 'linkedin'],
  [/(^|\.)t\.me$|(^|\.)telegram\.me$/, 'telegram'], [/(^|\.)wa\.me$|(^|\.)whatsapp\.com$/, 'whatsapp'],
];

/** Normaliza lo que escribió la persona a un enlace seguro, o null si no sirve. */
export function normalizeSocialHref(raw: unknown, network?: string): string | null {
  const v = String(raw ?? '').trim();
  if (!v || v.length > 300) return null;
  if (/^(javascript|data|vbscript|file):/i.test(v)) return null;
  if (/^mailto:/i.test(v)) return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(v) ? v : null;
  if (/^tel:/i.test(v)) return /^tel:\+?[\d\s().-]{5,}$/i.test(v) ? v : null;
  if (network === 'email' || /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v)) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? `mailto:${v}` : null;
  if (network === 'phone') {
    const digits = v.replace(/[^\d+]/g, '');
    return digits.replace(/\D/g, '').length >= 7 ? `tel:${digits}` : null;
  }
  const withScheme = /^https?:\/\//i.test(v) ? v : /^[a-z][a-z0-9+.-]*:/i.test(v) ? '' : `https://${v}`;
  if (!withScheme) return null;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Adivina la red por el enlace (para elegir el icono solo). */
export function guessNetwork(href: string): string {
  if (/^mailto:/i.test(href)) return 'email';
  if (/^tel:/i.test(href)) return 'phone';
  try {
    const host = new URL(href).hostname.toLowerCase();
    for (const [re, key] of HOSTS) if (re.test(host)) return key;
  } catch { /* nada */ }
  return 'web';
}

/** Limpia la lista guardada: solo entradas con enlace válido, con tope, y red/icono conocido. */
export function normalizeSocials(list: unknown): SocialLink[] {
  if (!Array.isArray(list)) return [];
  const out: SocialLink[] = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const r = it as Record<string, unknown>;
    const icon = typeof r.network === 'string' ? r.network : undefined;
    const keepIcon = icon && (isKnownNetwork(icon) || /^lib:[a-z0-9-]{1,40}$/.test(icon)) ? icon : undefined;
    const href = normalizeSocialHref(r.href, keepIcon);
    if (!href) continue;
    const network = keepIcon ?? guessNetwork(href);
    const label = String(r.label ?? '').trim().slice(0, 40) || networkLabel(network.startsWith('lib:') ? 'web' : network);
    out.push({ label, href, network });
    if (out.length >= MAX_SOCIALS) break;
  }
  return out;
}

/**
 * Redes que se muestran en el pie de página. Por defecto son las de «Sobre nosotros» (así un cambio se ve en los dos sitios);
 * si el comercio eligió otras para el pie (`sameAsAbout === false`) se usan las del pie. Si «Sobre nosotros» no tiene
 * ninguna, se usan las del pie (compatibilidad con tiendas anteriores).
 */
export function footerSocials(c: { about: { socials?: SocialLink[] }; footer: { socials?: SocialLink[]; sameAsAbout?: boolean } }): SocialLink[] {
  const own = c.footer.socials ?? [];
  if (c.footer.sameAsAbout === false) return own;
  const about = c.about.socials ?? [];
  return about.length ? about : own;
}
