/**
 * Teléfono de WhatsApp de la tienda: el +58 (Venezuela) va fijo y la persona escribe solo los 10 dígitos
 * (ej. 414 1234567). Se guarda completo («584141234567»), igual que antes.
 */
export const VE_CODE = '58';
export const LOCAL_DIGITS = 10;

const digitsOf = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Lo que se escribe en la casilla → solo los 10 dígitos (quita el 0 inicial, el 58 o el + si los pegan). */
export function cleanLocal(raw: string): string {
  let d = digitsOf(raw);
  if (d.startsWith('00')) d = d.slice(2);
  // Un número local venezolano nunca empieza por 5, así que un «58» al inicio es el código de país.
  if (d.startsWith(VE_CODE)) d = d.slice(2);
  d = d.replace(/^0+/, '');
  return d.slice(0, LOCAL_DIGITS);
}

/** Lo que se guarda: «58» + dígitos. Vacío si no hay nada. */
export function toStored(local: string): string {
  const d = cleanLocal(local);
  return d ? VE_CODE + d : '';
}

/** Lo que se muestra en la casilla (sin el 58). Un número de otro país se muestra completo. */
export function toLocal(stored: unknown): string {
  const d = digitsOf(stored);
  if (!d) return '';
  return d.startsWith(VE_CODE) ? d.slice(2, 2 + LOCAL_DIGITS) : d;
}

export const isForeign = (stored: unknown): boolean => {
  const d = digitsOf(stored);
  return d.length > 0 && !d.startsWith(VE_CODE);
};

/** Mensaje para la persona, o '' si el número sirve. */
export function phoneError(stored: unknown): string {
  const d = digitsOf(stored);
  if (!d) return 'Escribe el número de WhatsApp de la tienda.';
  if (isForeign(stored)) return d.length >= 10 ? '' : 'Escribe un número de WhatsApp válido.';
  return d.length === VE_CODE.length + LOCAL_DIGITS ? '' : `Escribe los ${LOCAL_DIGITS} dígitos, sin el 0 del inicio (ej. 414 1234567).`;
}
