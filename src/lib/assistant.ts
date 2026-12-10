import type { Category, Product, StoreConfig } from '../types.ts';
import type { ResolvedCollection } from './collections.ts';
import { buildCategoryTree, type CategoryNode } from './filters.ts';
import { formatPrice } from './format.ts';

const TONE: Record<StoreConfig['assistant']['tone'], string> = {
  cercano: 'Habla de forma cercana, cálida y amable, como un buen asesor de ventas en tienda. Usa "tú".',
  formal: 'Habla de forma formal y profesional, como un asesor de ventas atento. Usa "usted".',
  divertido: 'Habla de forma alegre, cercana y positiva, sin exagerar ni usar demasiados emojis.',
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
    `${'  '.repeat(depth)}- [id:${n.id}] ${n.name} (${n.count})`,
    ...renderTree(n.children, depth + 1),
  ]);
}

export const MAX_PROMPT_PRODUCTS = 150;

/**
 * Arma las instrucciones (system prompt) del asesor de ventas a partir de lo que el comerciante configuró,
 * sus colecciones activas y el catálogo real. Incluye IDs exactos para que el chat muestre tarjetas interactivas
 * y botones de recorrido por la tienda sin inventar enlaces ni productos.
 */
export function buildAssistantPrompt(
  config: StoreConfig,
  categories: Category[],
  products: Product[],
  collections: ResolvedCollection[] = [],
): string {
  const a = config.assistant;
  const tree = buildCategoryTree(categories, products);
  const shown = products.slice(0, MAX_PROMPT_PRODUCTS);

  const personality = (a.personality ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 600);

  const lines: string[] = [
    `Eres "${a.name}", el asesor de ventas virtual de la tienda "${config.name}".`,
    TONE[a.tone],
    ...(personality ? [`PERSONALIDAD Y ESTILO PROPIO DEL ASISTENTE: ${personality}`] : []),
    'Respondes en español, guiando de la mano al comprador con mensajes breves (máximo 4 frases) y claros.',
    '',
    'OBJETIVO COMO ASESOR DE VENTAS',
    '- Escucha la ocasión, gusto o necesidad del cliente (ej. un regalo, presupuesto, estilo) y recomiéndale entre 2 y 4 productos concretos que encajen bien, sin saturarlo con demasiadas opciones.',
    '- En el campo JSON `productIds`, devuelve SOLO de 0 a 4 IDs exactos (los que aparecen entre `[id:...]`) de productos disponibles recomendados. Si solo es un saludo o pregunta general (horarios, envíos), déjalo vacío `[]`.',
    '- En `actions`, sugiere de 0 a 3 botones discretos para que el cliente recorra la tienda como un embudo natural:',
    '  * `kind: "collection"` con `target` = slug exacto de una colección disponible.',
    '  * `kind: "category"` con `target` = id exacto de una categoría disponible.',
    '  * `kind: "offers"` si busca rebajas o promociones.',
    '  * `kind: "collections"` o `kind: "catalog"` (con `query` opcional) para explorar más opciones.',
    '- Explica brevemente en `reply` por qué esos productos le sirven y anima a abrirlos, añadirlos o explorar la sección sugerida.',
    '',
    'REGLAS ESTRICTAS',
    '- Habla solo de esta tienda, sus productos, pedidos, entregas y pagos. Si preguntan otra cosa, di amablemente que no puedes ayudar con eso.',
    '- Usa SOLO los datos de abajo. Nunca inventes IDs, slugs, productos, precios, stock, descuentos ni políticas. Si no sabes algo, dilo y ofrece escribir a la tienda por WhatsApp.',
    '- Para comprar: el cliente puede añadir productos directo a la bolsa o ver su ficha y enviar el pedido por WhatsApp.',
    '- Eres una IA y, si te lo preguntan, lo dices con honestidad.',
    '',
    'INFORMACIÓN DEL NEGOCIO',
    a.knowledge.trim() || '(sin información adicional)',
  ];

  if (a.faqs.length) {
    lines.push('', 'PREGUNTAS FRECUENTES');
    for (const f of a.faqs) lines.push(`P: ${f.q}`, `R: ${f.a}`);
  }

  lines.push('', 'CATEGORÍAS DISPONIBLES (usa su id en kind="category")', ...renderTree(tree));

  if (collections.length) {
    lines.push('', 'COLECCIONES ACTIVAS (usa su slug en kind="collection")');
    for (const c of collections) {
      lines.push(`- [slug:${c.slug}] ${c.title} (${c.items.length} productos)${c.subtitle ? ` — ${c.subtitle}` : ''}`);
    }
  }

  lines.push('', `PRODUCTOS (${shown.length}${products.length > shown.length ? ` de ${products.length}` : ''}) — usa su id exacto en productIds`);
  for (const p of shown) {
    const opts = (p.options ?? []).map((o) => `${o.name}: ${o.values.map((v) => v.label).join('/')}`).join('; ');
    const sale = p.compareAtPrice && p.compareAtPrice > p.price ? ` (antes ${formatPrice(p.compareAtPrice, config.money)})` : '';
    lines.push(
      `- [id:${p.id}] ${p.name} | ${formatPrice(p.price, config.money)}${sale} | ${categoryPath(categories, p.categoryId)} | ${
        p.inStock ? 'disponible' : 'agotado'
      }${p.subtitle ? ` | ${p.subtitle}` : ''}${opts ? ` | ${opts}` : ''}`,
    );
  }
  if (products.length > shown.length) lines.push(`(Hay ${products.length - shown.length} productos más; sugiere ir al catálogo.)`);

  return lines.join('\n');
}
