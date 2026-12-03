import type { CartItem, MoneyConfig } from '../types.ts';
import { describeSelections } from './cart.ts';
import { formatPrice, formatSecondary } from './format.ts';

/**
 * Deja solo dígitos y arma el número internacional.
 * - "0414-123.4567"      -> "584141234567" (prefijo por defecto: Venezuela 58)
 * - "+58 414 123 4567"   -> "584141234567"
 * - "00584141234567"     -> "584141234567"
 * Si pegas números de otro país, escríbelos completos con su código (ej. 573001234567).
 */
export function normalizePhone(raw: string, defaultCountry = '58'): string {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  digits = digits.replace(/^0+/, '');
  if (digits.length > 0 && digits.length <= 10) digits = defaultCountry + digits;
  return digits;
}

/** Código corto para que cliente y comerciante se entiendan: "A7K2QX". */
export function makeOrderCode(random: () => number = Math.random): string {
  // Sin 0/O/1/I para que no se confundan al leerlo.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(random() * alphabet.length)];
  return code;
}

export interface OrderMessageInput {
  storeName: string;
  code: string;
  customerName: string;
  fulfillment?: string;
  note?: string;
  items: CartItem[];
  subtotal: number;
  money: MoneyConfig;
}

const MAX_MESSAGE_LENGTH = 1500;

export function buildOrderMessage(input: OrderMessageInput): string {
  const { items, money } = input;
  const header = [
    `Hola, ${input.storeName}. Quiero hacer este pedido (#${input.code}):`,
    '',
  ];

  const footer: string[] = [''];
  const secondary = formatSecondary(input.subtotal, money);
  footer.push(
    `Total: ${formatPrice(input.subtotal, money)}${secondary ? ` (${secondary})` : ''}`,
  );
  if (input.fulfillment) footer.push(`Entrega: ${input.fulfillment}`);
  if (input.note?.trim()) footer.push(`Nota: ${input.note.trim()}`);
  footer.push(`Nombre: ${input.customerName.trim()}`);

  const lineFor = (item: CartItem) => {
    const extra = describeSelections(item.selections);
    const total = formatPrice(item.price * item.quantity, money);
    return `• ${item.quantity} × ${item.name}${extra ? ` (${extra})` : ''} — ${total}`;
  };

  // Si el pedido es enorme se recortan renglones para que el enlace de WhatsApp no se rompa.
  const lines: string[] = [];
  let used = [...header, ...footer].join('\n').length;
  for (let index = 0; index < items.length; index += 1) {
    const line = lineFor(items[index]!);
    if (used + line.length + 1 > MAX_MESSAGE_LENGTH) {
      lines.push(`… y ${items.length - index} producto(s) más (los detallo por aquí).`);
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }

  return [...header, ...lines, ...footer].join('\n');
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  return `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(message)}`;
}

export interface CheckoutInput {
  name: string;
  fulfillment: string;
  note: string;
}

export interface CheckoutErrors {
  name?: string;
  fulfillment?: string;
}

export function validateCheckout(
  input: CheckoutInput,
  fulfillmentOptions: string[],
): { valid: boolean; errors: CheckoutErrors } {
  const errors: CheckoutErrors = {};
  if (input.name.trim().length < 2) errors.name = 'Escribe tu nombre para que sepamos quién eres.';
  if (fulfillmentOptions.length > 0 && !fulfillmentOptions.includes(input.fulfillment)) {
    errors.fulfillment = 'Elige cómo quieres recibir tu pedido.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
