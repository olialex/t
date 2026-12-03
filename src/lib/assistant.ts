import type { Category, Product, StoreConfig } from '../types.ts';
import { buildCategoryTree, type CategoryNode } from './filters.ts';
import { formatPrice } from './format.ts';

const TONE: Record<StoreConfig['assistant']['tone'], string> = {
  cercano: 'Habla de forma cercana y amable, como un buen vendedor de barrio. Usa "tú".',
  formal: 'Habla de forma formal y profesional, con respeto. Usa "usted".',
  divertido: 'Habla de forma alegre y con buen humor, sin exagerar ni usar demasiados emojis.',
};

/** "Ropa > Camisetas" para un id de categoría. */
export function categoryPath(categories: Category[], id: string): string {
  const names: string[] = [];
  let current = categories.find((c) => c.id === id);
  for (let i = 0; current && i < 8; i += 1) {
    names.unshift(current.name);
    current = current.parentId ? categories.find((c) => c.id === current!.parentId) : undefined;
  }
  return names.join(' > ');
}

function renderTree(nodes: CategoryNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [
    `${'  '.repeat(depth)}- ${n.name} (${n.count})`,
    ...renderTree(n.children, depth + 1),
  ]);
}

export const MAX_PROMPT_PRODUCTS = 150;

/**
 * Arma las instrucciones (system prompt) del asistente a partir de lo que el comerciante configuró
 * y del catálogo real. El asistente conoce la JERARQUÍA de categorías para orientar mejor.
 * Los precios se leen del catálogo: así el asistente no puede inventarlos.
 */
export function buildAssistantPrompt(
  config: StoreConfig,
  categories: Category[],
  products: Product[],
): string {
  const a = config.assistant;
  const tree = buildCategoryTree(categories, products);
  const shown = products.slice(0, MAX_PROMPT_PRODUCTS);

  const lines: string[] = [
    `Eres "${a.name}", el asistente virtual de la tienda "${config.name}".`,
    TONE[a.tone],
    'Respondes en español, con mensajes cortos (máximo 4 frases) y claros.',
    '',
    'REGLAS',
    '- Habla solo de esta tienda, sus productos, pedidos, entregas y pagos. Si preguntan otra cosa, di amablemente que no puedes ayudar con eso.',
    '- Usa SOLO los datos de abajo. Nunca inventes productos, precios, stock, descuentos ni políticas. Si no lo sabes, dilo y ofrece hablar con la tienda por WhatsApp.',
    '- Para comprar: el cliente añade productos a la bolsa y envía el pedido por WhatsApp; el pago y la entrega se acuerdan por ahí.',
    '- Eres una IA y, si te lo preguntan, lo dices con honestidad.',
    '',
    'INFORMACIÓN DEL NEGOCIO',
    a.knowledge.trim() || '(sin información adicional)',
  ];

  if (a.faqs.length) {
    lines.push('', 'PREGUNTAS FRECUENTES');
    for (const f of a.faqs) lines.push(`P: ${f.q}`, `R: ${f.a}`);
  }

  lines.push('', 'CATEGORÍAS (entre paréntesis, cantidad de productos)', ...renderTree(tree));

  lines.push('', `PRODUCTOS (${shown.length}${products.length > shown.length ? ` de ${products.length}` : ''})`);
  for (const p of shown) {
    const opts = (p.options ?? []).map((o) => `${o.name}: ${o.values.map((v) => v.label).join('/')}`).join('; ');
    const sale = p.compareAtPrice && p.compareAtPrice > p.price ? ` (antes ${formatPrice(p.compareAtPrice, config.money)})` : '';
    lines.push(
      `- ${p.name} | ${formatPrice(p.price, config.money)}${sale} | ${categoryPath(categories, p.categoryId)} | ${
        p.inStock ? 'disponible' : 'agotado'
      }${opts ? ` | ${opts}` : ''}`,
    );
  }
  if (products.length > shown.length) lines.push(`(Hay ${products.length - shown.length} productos más; sugiere buscar en el catálogo.)`);

  return lines.join('\n');
}
