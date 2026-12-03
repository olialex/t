import type { MoneyConfig } from '../types.ts';

/**
 * TASA DEL DÍA (Bs por 1 USD)
 * Los precios van en USD y el equivalente en Bs sale de la tasa de cada tienda.
 * Si la tasa lleva más de RATE_STALE_DAYS días sin cambiarse, el panel avisa.
 */
export const RATE_STALE_DAYS = 2;
const DAY = 86_400_000;

export type RateStatus =
  | { state: 'off' } // la tienda no muestra Bs
  | { state: 'ok'; days: number }
  | { state: 'stale'; days: number }
  | { state: 'unknown' }; // hay tasa pero nunca se registró cuándo se puso

export function rateStatus(money: MoneyConfig, now: Date = new Date()): RateStatus {
  const sec = money.secondary;
  if (!sec || !(sec.rate > 0)) return { state: 'off' };
  const t = sec.updatedAt ? Date.parse(sec.updatedAt) : NaN;
  if (!Number.isFinite(t)) return { state: 'unknown' };
  const days = Math.max(0, Math.floor((now.getTime() - t) / DAY));
  // La tasa oficial se publica en días hábiles: automática tolera un fin de semana (3 días).
  const limit = sec.mode === 'auto' ? RATE_STALE_DAYS + 1 : RATE_STALE_DAYS;
  return days > limit ? { state: 'stale', days } : { state: 'ok', days };
}

/** Devuelve la configuración de dinero con la tasa nueva y la fecha de hoy. */
export function withRate(money: MoneyConfig, rate: number, now: Date = new Date()): MoneyConfig {
  const symbol = money.secondary?.symbol ?? 'Bs';
  return { ...money, secondary: { symbol, rate, updatedAt: now.toISOString() } };
}

/** "45,5" o "45.5" -> 45.5; null si no es un número mayor que 0. */
export function parseRate(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10_000) / 10_000 : null;
}
