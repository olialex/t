import type { MoneyConfig } from '../types.ts';

/** Formatea un número con el idioma del comercio: 1234.5 -> "1.234,50" (es-VE). */
function formatNumber(value: number, locale: string, forceDecimals: boolean): string {
  const hasCents = Math.round(value * 100) % 100 !== 0;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: forceDecimals || hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Precio principal: "$12" o "$12,50". */
export function formatPrice(amount: number, money: MoneyConfig): string {
  return `${money.symbol}${formatNumber(amount, money.locale, false)}`;
}

/** Precio en moneda secundaria (si existe tasa): "Bs 1.234,50". Si no, devuelve null. */
export function formatSecondary(amount: number, money: MoneyConfig): string | null {
  const sec = money.secondary;
  if (!sec || !(sec.rate > 0)) return null;
  return `${sec.symbol} ${formatNumber(amount * sec.rate, money.locale, true)}`;
}

/** Texto del badge de tasa: { value: "Bs 932,09", date: "02/12" } o null si no hay tasa. */
export function formatRateBadge(money: MoneyConfig): { value: string; date: string | null } | null {
  const sec = money.secondary;
  if (!sec || !(sec.rate > 0)) return null;
  const value = `${sec.symbol} ${formatNumber(sec.rate, money.locale, true)}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(sec.updatedAt ?? '');
  return { value, date: m ? `${m[3]}/${m[2]}` : null };
}

/** Escapa texto para meterlo en HTML a mano (solo se usa en casos puntuales). */
export function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface TitleSegment {
  text: string;
  highlight: boolean;
}

/**
 * Convierte "Todo para tu *hogar* ideal" en partes normales y resaltadas.
 * Así el comerciante resalta palabras sin escribir HTML (más seguro).
 */
export function splitHighlight(title: string): TitleSegment[] {
  const parts = String(title).split('*');
  const segments: TitleSegment[] = [];
  parts.forEach((text, index) => {
    if (text === '') return;
    segments.push({ text, highlight: index % 2 === 1 });
  });
  // Si el comerciante dejó un asterisco sin cerrar, no resaltamos nada.
  if (parts.length % 2 === 0) {
    return [{ text: String(title).replaceAll('*', ''), highlight: false }];
  }
  return segments;
}

/** Texto plural simple: plural(1,'producto','productos') -> "1 producto". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
