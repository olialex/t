import type { AdminProduct, Order, ProductDraft, ProductPatch } from '../../admin/types.ts';
import type { Category, Collection, StoreConfig } from '../../types.ts';
import { deepClone } from '../clone.ts';
import { toCsv } from '../csv.ts';
import { categoryPath } from '../assistant.ts';
import { computeDashboard } from '../dashboard.ts';
import { normalizeText } from '../filters.ts';
import { formatPrice } from '../format.ts';
import { analyzeImport, buildProducts, categoryKey } from '../product-import.ts';
import { formatOfferEndsShort, normalizeOfferEndInput, slugify, uniqueSlug } from '../products-admin.ts';
import { DEFAULT_MODEL, resolveGeminiModel, type ChatTurn } from './gemini.ts';

/**
 * LÓGICA PURA DEL COPILOTO IA PARA ADMINISTRADORES
 * - Construye contexto seguro con catálogo, pedidos, inventario y archivo CSV adjunto.
 * - Interpreta y valida propuestas estructuradas de cambios (stock, ofertas, precios, productos, CSV).
 * - Nunca aplica cambios automáticamente: genera vista previa humana + plan ejecutable tras confirmación del admin.
 * - Exporta reportes a CSV (protegido contra inyección de fórmulas) y PDF 1.4 válido sin dependencias externas.
 */

export const ADMIN_DEFAULT_MODEL = 'gemini-4-hydrogen';
export const MAX_ADMIN_TURNS = 14;
export const MAX_ADMIN_CHARS = 2400;
export const MAX_ADMIN_PROMPT_PRODUCTS = 250;
export const MAX_ADMIN_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_ADMIN_CSV_PREVIEW_ROWS = 120;
export const MAX_ADMIN_OPERATIONS = 250;

export function resolveAdminGeminiModel(raw?: string): string {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) return ADMIN_DEFAULT_MODEL;
  return resolveGeminiModel(cleaned) || DEFAULT_MODEL;
}

// ---------- Tipos de operaciones, reportes y cambios resueltos ----------

export type AdminOperationType =
  | 'set_stock'
  | 'adjust_stock'
  | 'set_price'
  | 'apply_offer'
  | 'clear_offer'
  | 'set_active'
  | 'update_product'
  | 'create_product'
  | 'apply_attached_csv';

export interface RawAdminOperation {
  type: AdminOperationType;
  productId?: string;
  stock?: number | null;
  delta?: number;
  price?: number;
  compareAtPrice?: number | null;
  discountPercent?: number;
  salePrice?: number;
  offerEndsAt?: string | null;
  active?: boolean;
  name?: string;
  categoryId?: string;
  categoryName?: string;
  sku?: string;
  subtitle?: string;
  description?: string;
  restoreOriginalPrice?: boolean;
  onExisting?: 'update' | 'skip';
  reason?: string;
}

export interface AdminReport {
  title: string;
  subtitle?: string;
  generatedAt?: string;
  summaryLines: string[];
  columns: string[];
  rows: string[][];
  suggestedFormats: ('csv' | 'pdf')[];
}

export interface ParsedAdminReply {
  text: string;
  operations: RawAdminOperation[];
  report?: AdminReport;
  empty: boolean;
}

export interface ResolvedAdminChange {
  id: string;
  type: AdminOperationType;
  label: string;
  detail: string;
  productId?: string;
  patch?: ProductPatch;
  fullDraft?: ProductDraft;
  createNewCategoryName?: string;
  csvMode?: 'update' | 'skip';
}

export interface AdminAttachmentInput {
  fileName: string;
  csvText: string;
}

// ---------- Sanitización de entrada y adjuntos CSV ----------

export function stripCtrl(s: string, maxLen = 1000): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

export function sanitizeAdminTurns(raw: unknown): ChatTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ChatTurn[] = [];
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue;
    const { role, content } = t as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const text = stripCtrl(content, MAX_ADMIN_CHARS);
    if (text) turns.push({ role, content: text });
  }
  const last = turns.slice(-MAX_ADMIN_TURNS);
  while (last.length && last[0]!.role !== 'user') last.shift();
  if (!last.length || last[last.length - 1]!.role !== 'user') return null;
  return last;
}

export function summarizeCsvAttachment(
  attachment: AdminAttachmentInput,
  products: AdminProduct[],
  categories: Category[],
): string {
  const safeName = stripCtrl(attachment.fileName || 'archivo.csv', 80);
  const analysis = analyzeImport(attachment.csvText, {
    products,
    categories,
    onExisting: 'update',
  });
  const lines: string[] = [
    `ARCHIVO ADJUNTO DEL ADMINISTRADOR: "${safeName}"`,
  ];
  if (analysis.fatal.length) {
    lines.push(`Errores de formato detectados: ${analysis.fatal.join(' | ')}`);
  } else {
    lines.push(
      `Columnas: ${analysis.headers.join(' | ')}`,
      `Resumen análisis CSV: ${analysis.counts.total} filas (${analysis.counts.create} productos nuevos, ${analysis.counts.update} existentes a actualizar, ${analysis.counts.warn} con avisos, ${analysis.counts.error} con errores).`,
    );
    if (analysis.newCategories.length) {
      lines.push(`Categorías nuevas a crear si se importa: ${analysis.newCategories.map((p) => p.join(' > ')).join(', ')}`);
    }
    const previewRows = analysis.rows.slice(0, MAX_ADMIN_CSV_PREVIEW_ROWS);
    lines.push('Filas del CSV (máx. 120):');
    for (const r of previewRows) {
      const target = r.matchId ? `actualiza:${r.matchId}` : r.action === 'create' ? 'nuevo' : 'omitido';
      const stockTxt = r.data.stock === undefined ? '-' : r.data.stock === null ? 'ilimitado' : String(r.data.stock);
      const cmpTxt = r.data.compareAtPrice !== undefined ? ` | regular:${r.data.compareAtPrice}` : '';
      const catTxt = r.category?.join(' > ') || '-';
      const errTxt = r.issues.length ? ` | notas:${r.issues.join('; ')}` : '';
      lines.push(
        `- L${r.line} [${target}/${r.status}] nombre="${r.data.name ?? ''}" | sku="${r.data.sku ?? ''}" | precio=${r.data.price ?? '-'}${cmpTxt} | stock=${stockTxt} | cat="${catTxt}"${errTxt}`,
      );
    }
    if (analysis.rows.length > previewRows.length) {
      lines.push(`(... y ${analysis.rows.length - previewRows.length} filas más; usar type="apply_attached_csv" las procesará todas.)`);
    }
  }
  return lines.join('\n');
}

// ---------- System prompt del copiloto ----------

export function buildAdminAssistantPrompt(ctx: {
  config: StoreConfig;
  categories: Category[];
  collections: Collection[];
  products: AdminProduct[];
  orders: Order[];
  attachment?: AdminAttachmentInput | null;
  now?: Date;
}): string {
  const now = ctx.now ?? new Date();
  const dash = computeDashboard(ctx.orders, ctx.products, now);
  const shown = ctx.products.slice(0, MAX_ADMIN_PROMPT_PRODUCTS);
  const stockValue = ctx.products.reduce(
    (sum, p) => (p.active && typeof p.stock === 'number' && p.stock > 0 ? sum + p.price * p.stock : sum),
    0,
  );
  const byStatus = {
    pending: ctx.orders.filter((o) => o.status === 'pending').length,
    confirmed: ctx.orders.filter((o) => o.status === 'confirmed').length,
    paid: ctx.orders.filter((o) => o.status === 'paid').length,
    completed: ctx.orders.filter((o) => o.status === 'completed').length,
    cancelled: ctx.orders.filter((o) => o.status === 'cancelled').length,
  };

  const orders7d = dash.days.reduce((s, d) => s + d.orders, 0);
  const lines: string[] = [
    `Eres el Copiloto IA Privado del administrador de la tienda "${ctx.config.name}" (slug: ${ctx.config.slug}).`,
    `Fecha actual: ${now.toISOString().slice(0, 10)}. Moneda principal: ${ctx.config.money.symbol} (${ctx.config.money.currency || 'USD'}).`,
    '',
    'TU MISIÓN CON EL ADMINISTRADOR',
    '1. Responder análisis, resúmenes ejecutivos, métricas de ventas e inventario con los datos reales de abajo.',
    '2. Si pide un reporte, resumen exportable, tabla o archivo PDF/CSV: completa el campo JSON `report` con columnas y filas reales, claros resúmenes y `suggestedFormats` (`["pdf"]`, `["csv"]` o ambos).',
    '3. Si pide realizar modificaciones (cambiar stock, aplicar ofertas/descuentos, quitar ofertas, cambiar precios, activar/desactivar productos, crear/editar productos o aplicar un CSV adjunto):',
    '   - Explica CLARAMENTE en `reply` exactamente qué cambios propones hacer y por qué (productos afectados, valores actuales vs nuevos).',
    '   - Llena el arreglo `operations` con operaciones estructuradas válidas. NUNCA digas que ya se guardaron en la base de datos: explica que quedaron listas para que el administrador pulse «Aplicar cambios» y confirme.',
    '   - Si adjuntó un archivo CSV válido con productos nuevos o actualizaciones masivas, usa `{ "type": "apply_attached_csv", "onExisting": "update", "reason": "..." }` para aplicar todas las filas del CSV, O operaciones específicas si pidió modificar solo ciertos campos/porcentajes.',
    '',
    'REGLAS DE SEGURIDAD Y PRECISIÓN',
    '- Usa únicamente IDs reales de productos (`productId`) y categorías (`categoryId`) listados abajo. Nunca inventes IDs ni datos de ventas.',
    '- Para `apply_offer`: indica `productId`, `discountPercent` (1 a 90) o `salePrice` (< precio actual), y opcionalmente `offerEndsAt` (`YYYY-MM-DD`).',
    '- Para `clear_offer`: indica `productId` y `restoreOriginalPrice: true` si debe volver al precio anterior (compareAtPrice).',
    '- Para `set_stock`: indica `productId` y `stock` (entero >= 0, o `null` para stock ilimitado).',
    '- Para `create_product`: usa `name`, `price` (> 0), opcional `stock`, `categoryId` o `categoryName`, `sku`, `subtitle`, `description`.',
    '- Responde siempre en español claro y conciso.',
    '',
    'MÉTRICAS ACTUALES DEL NEGOCIO',
    `- Productos totales: ${ctx.products.length} (activos: ${ctx.products.filter((p) => p.active).length}, agotados: ${dash.outOfStock.length}, stock bajo <=5: ${dash.lowStock.length})`,
    `- Valor estimado del inventario con stock controlado: ${formatPrice(stockValue, ctx.config.money)}`,
    `- Pedidos totales: ${ctx.orders.length} (pendientes: ${byStatus.pending}, confirmados: ${byStatus.confirmed}, pagados: ${byStatus.paid}, completados: ${byStatus.completed}, cancelados: ${byStatus.cancelled})`,
    `- Ingresos últimos 7 días (confirmados/pagados/completados): ${formatPrice(dash.revenue7d, ctx.config.money)} (${orders7d} pedidos, ticket promedio ${formatPrice(dash.averageTicket7d, ctx.config.money)})`,
  ];

  if (dash.topProducts.length) {
    lines.push(
      `- Top productos más vendidos (últimos 7 días): ${dash.topProducts.map((t) => `${t.name} (${t.units} u.)`).join(' | ')}`,
    );
  }

  lines.push('', 'CATEGORÍAS DISPONIBLES (categoryId)');
  for (const c of ctx.categories) {
    lines.push(`- [id:${c.id}] ${categoryPath(ctx.categories, c.id) || c.name}`);
  }

  if (ctx.collections.length) {
    lines.push('', 'COLECCIONES');
    for (const col of ctx.collections) {
      lines.push(`- [slug:${col.slug}] ${col.title} (${col.productIds.length} productos)`);
    }
  }

  lines.push('', `CATÁLOGO DE PRODUCTOS (${shown.length}${ctx.products.length > shown.length ? ` de ${ctx.products.length}` : ''})`);
  for (const p of shown) {
    const cmp = p.compareAtPrice && p.compareAtPrice > p.price ? ` | regular:${p.compareAtPrice}` : '';
    const offerEnd = cmp && p.offerEndsAt ? ` | hasta:${p.offerEndsAt.slice(0, 10)}` : '';
    const stk = p.stock === null ? 'ilimitado' : String(p.stock);
    const cat = categoryPath(ctx.categories, p.categoryId) || p.categoryId;
    lines.push(
      `- [id:${p.id}] ${p.name} | sku:${p.sku || '-'} | precio:${p.price}${cmp}${offerEnd} | stock:${stk} | activo:${p.active ? 'si' : 'no'} | catId:${p.categoryId} (${cat})`,
    );
  }

  const recentOrders = ctx.orders.slice(0, 40);
  if (recentOrders.length) {
    lines.push('', `PEDIDOS RECIENTES (${recentOrders.length} de ${ctx.orders.length})`);
    for (const o of recentOrders) {
      const itemsTxt = o.items.map((i) => `${i.quantity}x ${i.name}`).join(', ');
      lines.push(`- #${o.code} | ${o.createdAt.slice(0, 10)} | ${o.status} | ${o.customer} | ${formatPrice(o.total, ctx.config.money)} | ${itemsTxt}`);
    }
  }

  if (ctx.attachment && ctx.attachment.csvText.trim()) {
    lines.push('', summarizeCsvAttachment(ctx.attachment, ctx.products, ctx.categories));
  }

  return lines.join('\n');
}

// ---------- Parseo y validación de respuesta estructurada ----------

const VALID_OP_TYPES = new Set<AdminOperationType>([
  'set_stock',
  'adjust_stock',
  'set_price',
  'apply_offer',
  'clear_offer',
  'set_active',
  'update_product',
  'create_product',
  'apply_attached_csv',
]);

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function sanitizeReport(raw: unknown): AdminReport | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const title = stripCtrl(String(r.title ?? ''), 120);
  const columns = Array.isArray(r.columns)
    ? r.columns.map((c) => stripCtrl(String(c ?? ''), 60)).filter(Boolean).slice(0, 16)
    : [];
  const rows = Array.isArray(r.rows)
    ? r.rows
        .filter(Array.isArray)
        .slice(0, 1000)
        .map((row) =>
          columns.length
            ? columns.map((_, idx) => stripCtrl(String(row[idx] ?? ''), 240))
            : (row as unknown[]).slice(0, 16).map((c) => stripCtrl(String(c ?? ''), 240)),
        )
    : [];
  const summaryLines = Array.isArray(r.summaryLines)
    ? r.summaryLines.map((l) => stripCtrl(String(l ?? ''), 220)).filter(Boolean).slice(0, 12)
    : [];
  if (!title && columns.length === 0 && summaryLines.length === 0) return undefined;
  const rawFormats = Array.isArray(r.suggestedFormats)
    ? r.suggestedFormats.filter((f): f is 'csv' | 'pdf' => f === 'csv' || f === 'pdf')
    : [];
  const suggestedFormats: ('csv' | 'pdf')[] = rawFormats.length ? [...new Set(rawFormats)] : ['pdf', 'csv'];
  return {
    title: title || 'Reporte de tienda',
    subtitle: typeof r.subtitle === 'string' && r.subtitle.trim() ? stripCtrl(r.subtitle, 160) : undefined,
    generatedAt: new Date().toISOString().slice(0, 10),
    summaryLines,
    columns,
    rows,
    suggestedFormats,
  };
}

function sanitizeRawOperation(raw: unknown): RawAdminOperation | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.type !== 'string' || !VALID_OP_TYPES.has(o.type as AdminOperationType)) return null;
  const op: RawAdminOperation = { type: o.type as AdminOperationType };
  if (typeof o.productId === 'string' && o.productId.trim()) op.productId = stripCtrl(o.productId, 80);
  if (o.stock === null) op.stock = null;
  else if (typeof o.stock === 'number' && Number.isFinite(o.stock) && o.stock >= 0) {
    op.stock = Math.min(1_000_000, Math.round(o.stock));
  }
  if (typeof o.delta === 'number' && Number.isFinite(o.delta)) op.delta = Math.round(o.delta);
  if (typeof o.price === 'number' && Number.isFinite(o.price) && o.price > 0 && o.price <= 1_000_000) {
    op.price = round2(o.price);
  }
  if (o.compareAtPrice === null) op.compareAtPrice = null;
  else if (typeof o.compareAtPrice === 'number' && Number.isFinite(o.compareAtPrice) && o.compareAtPrice > 0 && o.compareAtPrice <= 1_000_000) {
    op.compareAtPrice = round2(o.compareAtPrice);
  }
  if (typeof o.discountPercent === 'number' && Number.isFinite(o.discountPercent)) {
    op.discountPercent = Math.max(1, Math.min(95, round2(o.discountPercent)));
  }
  if (typeof o.salePrice === 'number' && Number.isFinite(o.salePrice) && o.salePrice > 0 && o.salePrice <= 1_000_000) {
    op.salePrice = round2(o.salePrice);
  }
  if (o.offerEndsAt === null || o.offerEndsAt === '') {
    op.offerEndsAt = null;
  } else if (typeof o.offerEndsAt === 'string' && o.offerEndsAt.trim()) {
    const iso = normalizeOfferEndInput(o.offerEndsAt);
    if (iso) op.offerEndsAt = iso;
  }
  if (typeof o.active === 'boolean') op.active = o.active;
  if (typeof o.name === 'string' && o.name.trim()) op.name = stripCtrl(o.name, 120);
  if (typeof o.categoryId === 'string' && o.categoryId.trim()) op.categoryId = stripCtrl(o.categoryId, 80);
  if (typeof o.categoryName === 'string' && o.categoryName.trim()) op.categoryName = stripCtrl(o.categoryName, 80);
  if (typeof o.sku === 'string') op.sku = stripCtrl(o.sku, 60);
  if (typeof o.subtitle === 'string') op.subtitle = stripCtrl(o.subtitle, 160);
  if (typeof o.description === 'string') op.description = stripCtrl(o.description, 2000);
  if (typeof o.restoreOriginalPrice === 'boolean') op.restoreOriginalPrice = o.restoreOriginalPrice;
  if (o.onExisting === 'update' || o.onExisting === 'skip') op.onExisting = o.onExisting;
  if (typeof o.reason === 'string' && o.reason.trim()) op.reason = stripCtrl(o.reason, 180);
  return op;
}

export function parseAdminAssistantReply(rawText: string): ParsedAdminReply {
  const trimmed = rawText.trim();
  if (!trimmed) return { text: '', operations: [], empty: true };
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === 'object' && typeof obj.reply === 'string') {
      const text = stripCtrl(obj.reply, 8000);
      const operations = Array.isArray(obj.operations)
        ? obj.operations.map(sanitizeRawOperation).filter((x): x is RawAdminOperation => x !== null).slice(0, MAX_ADMIN_OPERATIONS)
        : [];
      const report = sanitizeReport(obj.report);
      return { text, operations, report, empty: !text && operations.length === 0 && !report };
    }
  } catch {
    /* fallback a texto plano */
  }
  return { text: stripCtrl(trimmed, 8000), operations: [], empty: false };
}

// ---------- Resolución segura contra catálogo real ----------

export function resolveAdminOperations(
  operations: RawAdminOperation[],
  ctx: {
    products: AdminProduct[];
    categories: Category[];
    hasCsvAttachment?: boolean;
    csvCounts?: { create: number; update: number; error: number };
    money: StoreConfig['money'];
  },
): ResolvedAdminChange[] {
  const byId = new Map(ctx.products.map((p) => [p.id, p]));
  const catById = new Map(ctx.categories.map((c) => [c.id, c]));
  const catByNorm = new Map(ctx.categories.map((c) => [normalizeText(c.name), c]));
  const fallbackCatId = ctx.categories[0]?.id ?? '';
  const out: ResolvedAdminChange[] = [];

  operations.forEach((op, idx) => {
    const cid = `op-${idx + 1}`;
    if (op.type === 'apply_attached_csv') {
      if (!ctx.hasCsvAttachment) return;
      const mode = op.onExisting ?? 'update';
      const creates = ctx.csvCounts?.create ?? 0;
      const updates = mode === 'update' ? (ctx.csvCounts?.update ?? 0) : 0;
      if (creates + updates === 0) return;
      out.push({
        id: cid,
        type: op.type,
        label: 'Importar archivo CSV adjunto',
        detail: `${creates} nuevo(s), ${updates} actualización(es)${ctx.csvCounts?.error ? ` · ${ctx.csvCounts.error} fila(s) con error omitidas` : ''}`,
        csvMode: mode,
      });
      return;
    }

    if (op.type === 'create_product') {
      if (!op.name || op.name.length < 2 || op.price === undefined || op.price <= 0) return;
      let categoryId = op.categoryId && catById.has(op.categoryId) ? op.categoryId : '';
      let createNewCategoryName: string | undefined;
      if (!categoryId && op.categoryName) {
        const matched = catByNorm.get(normalizeText(op.categoryName));
        if (matched) categoryId = matched.id;
        else createNewCategoryName = op.categoryName;
      }
      if (!categoryId && !createNewCategoryName) categoryId = fallbackCatId;
      const cmp = op.compareAtPrice && op.compareAtPrice > op.price ? op.compareAtPrice : undefined;
      const draft: ProductDraft = {
        name: op.name,
        price: op.price,
        ...(cmp !== undefined ? { compareAtPrice: cmp } : {}),
        ...(cmp !== undefined && typeof op.offerEndsAt === 'string' ? { offerEndsAt: op.offerEndsAt } : {}),
        categoryId,
        stock: op.stock === undefined ? null : op.stock,
        active: op.active ?? true,
        images: [],
        options: [],
        specs: [],
        ...(op.sku ? { sku: op.sku } : {}),
        ...(op.subtitle ? { subtitle: op.subtitle } : {}),
        ...(op.description ? { description: op.description } : {}),
      };
      const stockLabel = draft.stock === null ? 'ilimitado' : `${draft.stock} u.`;
      out.push({
        id: cid,
        type: op.type,
        label: `Crear: ${draft.name}`,
        detail: `${formatPrice(draft.price, ctx.money)} · Stock: ${stockLabel}`,
        fullDraft: draft,
        ...(createNewCategoryName ? { createNewCategoryName } : {}),
      });
      return;
    }

    const cur = op.productId ? byId.get(op.productId) : undefined;
    if (!cur) return;

    if (op.type === 'set_stock') {
      if (op.stock === undefined) return;
      const from = cur.stock === null ? 'ilimitado' : String(cur.stock);
      const to = op.stock === null ? 'ilimitado' : String(op.stock);
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: `Stock: ${from} → ${to}`,
        patch: { stock: op.stock },
      });
      return;
    }

    if (op.type === 'adjust_stock') {
      if (op.delta === undefined || !Number.isFinite(op.delta)) return;
      const base = cur.stock ?? 0;
      const nextStock = Math.max(0, Math.min(1_000_000, Math.round(base + op.delta)));
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: `Stock: ${cur.stock === null ? 'ilimitado' : cur.stock} → ${nextStock}`,
        patch: { stock: nextStock },
      });
      return;
    }

    if (op.type === 'set_price') {
      if (op.price === undefined || op.price <= 0) return;
      const patch: ProductPatch = { price: op.price };
      if (cur.compareAtPrice !== undefined && cur.compareAtPrice <= op.price) {
        patch.compareAtPrice = undefined;
        patch.offerEndsAt = undefined;
      }
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: `Precio: ${formatPrice(cur.price, ctx.money)} → ${formatPrice(op.price, ctx.money)}`,
        patch,
      });
      return;
    }

    if (op.type === 'apply_offer') {
      const basePrice = cur.compareAtPrice && cur.compareAtPrice > cur.price ? cur.compareAtPrice : cur.price;
      let newPrice: number | undefined;
      if (op.salePrice !== undefined && op.salePrice > 0 && op.salePrice < basePrice) {
        newPrice = round2(op.salePrice);
      } else if (op.discountPercent !== undefined) {
        newPrice = round2(basePrice * (1 - op.discountPercent / 100));
      }
      if (newPrice === undefined || newPrice <= 0 || newPrice >= basePrice) return;
      const pct = Math.round((1 - newPrice / basePrice) * 100);
      const endsAt = typeof op.offerEndsAt === 'string' ? op.offerEndsAt : undefined;
      const patch: ProductPatch = {
        price: newPrice,
        compareAtPrice: basePrice,
        offerEndsAt: endsAt,
      };
      const endNote = endsAt ? ` · ${formatOfferEndsShort(endsAt)}` : '';
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: `Oferta -${pct}%: ${formatPrice(basePrice, ctx.money)} → ${formatPrice(newPrice, ctx.money)}${endNote}`,
        patch,
      });
      return;
    }

    if (op.type === 'clear_offer') {
      const restored = op.restoreOriginalPrice && cur.compareAtPrice && cur.compareAtPrice > cur.price
        ? cur.compareAtPrice
        : cur.price;
      const patch: ProductPatch = {
        price: restored,
        compareAtPrice: undefined,
        offerEndsAt: undefined,
      };
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: restored !== cur.price
          ? `Quitar oferta (vuelve a ${formatPrice(restored, ctx.money)})`
          : 'Quitar oferta',
        patch,
      });
      return;
    }

    if (op.type === 'set_active') {
      if (op.active === undefined) return;
      out.push({
        id: cid,
        type: op.type,
        productId: cur.id,
        label: cur.name,
        detail: op.active ? 'Visibilidad: Activo en tienda' : 'Visibilidad: Oculto en tienda',
        patch: { active: op.active },
      });
      return;
    }

    if (op.type === 'update_product') {
      const hasRichFields = op.sku !== undefined || op.subtitle !== undefined || op.description !== undefined;
      const patch: ProductPatch = {};
      const parts: string[] = [];
      if (op.name && op.name.length >= 2) { patch.name = op.name; parts.push(`Nombre → ${op.name}`); }
      if (op.price !== undefined && op.price > 0) { patch.price = op.price; parts.push(`Precio → ${formatPrice(op.price, ctx.money)}`); }
      if (op.compareAtPrice === null) { patch.compareAtPrice = undefined; patch.offerEndsAt = undefined; parts.push('Quitar precio anterior'); }
      else if (op.compareAtPrice !== undefined) {
        const effPrice = patch.price ?? cur.price;
        if (op.compareAtPrice > effPrice) {
          patch.compareAtPrice = op.compareAtPrice;
          parts.push(`Precio anterior → ${formatPrice(op.compareAtPrice, ctx.money)}`);
        }
      }
      if (op.offerEndsAt === null) {
        patch.offerEndsAt = undefined;
        parts.push('Quitar fecha límite oferta');
      } else if (typeof op.offerEndsAt === 'string') {
        const effPrice = patch.price ?? cur.price;
        const effCmp = 'compareAtPrice' in patch ? patch.compareAtPrice : cur.compareAtPrice;
        if (effCmp && effCmp > effPrice) {
          patch.offerEndsAt = op.offerEndsAt;
          parts.push(formatOfferEndsShort(op.offerEndsAt));
        }
      }
      if (op.stock !== undefined) {
        patch.stock = op.stock;
        parts.push(`Stock → ${op.stock === null ? 'ilimitado' : op.stock}`);
      }
      if (op.active !== undefined) {
        patch.active = op.active;
        parts.push(op.active ? 'Visible' : 'Oculto');
      }
      if (op.categoryId && catById.has(op.categoryId)) {
        patch.categoryId = op.categoryId;
        parts.push(`Categoría → ${catById.get(op.categoryId)!.name}`);
      }
      if (op.sku !== undefined) parts.push(`SKU → ${op.sku || '-'}`);
      if (op.subtitle !== undefined) parts.push('Actualizar subtítulo');
      if (op.description !== undefined) parts.push('Actualizar descripción');
      if (parts.length === 0) return;

      if (hasRichFields) {
        const draft: ProductDraft = {
          id: cur.id,
          slug: cur.slug,
          name: patch.name ?? cur.name,
          price: patch.price ?? cur.price,
          compareAtPrice: 'compareAtPrice' in patch ? patch.compareAtPrice : cur.compareAtPrice,
          offerEndsAt: 'offerEndsAt' in patch ? patch.offerEndsAt : cur.offerEndsAt,
          categoryId: patch.categoryId ?? cur.categoryId,
          stock: 'stock' in patch ? patch.stock! : cur.stock,
          active: patch.active ?? cur.active,
          sku: op.sku !== undefined ? (op.sku || undefined) : cur.sku,
          subtitle: op.subtitle !== undefined ? (op.subtitle || undefined) : cur.subtitle,
          description: op.description !== undefined ? (op.description || undefined) : cur.description,
          images: deepClone(cur.images),
          options: deepClone(cur.options),
          specs: deepClone(cur.specs),
          leadTime: cur.leadTime,
          seo: cur.seo ? deepClone(cur.seo) : undefined,
          foreign: cur.foreign ? deepClone(cur.foreign) : undefined,
        };
        out.push({ id: cid, type: op.type, productId: cur.id, label: cur.name, detail: parts.join(' · '), fullDraft: draft });
      } else {
        out.push({ id: cid, type: op.type, productId: cur.id, label: cur.name, detail: parts.join(' · '), patch });
      }
    }
  });

  return out;
}

export interface ExecutionPlan {
  patches: { id: string; patch: ProductPatch }[];
  saves: { draft: ProductDraft; createNewCategoryName?: string }[];
  csvImport?: {
    newCategories: string[][];
    buildWith: (createdCategoryIds: Map<string, string>, newId: () => string) => AdminProduct[];
  };
}

export function buildExecutionPlan(
  changes: ResolvedAdminChange[],
  ctx: {
    products: AdminProduct[];
    categories: Category[];
    attachment?: AdminAttachmentInput | null;
    now?: Date;
  },
): ExecutionPlan {
  const patches: { id: string; patch: ProductPatch }[] = [];
  const saves: { draft: ProductDraft; createNewCategoryName?: string }[] = [];
  let csvImport: ExecutionPlan['csvImport'];

  for (const c of changes) {
    if (c.patch && c.productId) {
      patches.push({ id: c.productId, patch: c.patch });
    } else if (c.fullDraft) {
      saves.push({ draft: deepClone(c.fullDraft), createNewCategoryName: c.createNewCategoryName });
    } else if (c.type === 'apply_attached_csv' && ctx.attachment?.csvText) {
      const analysis = analyzeImport(ctx.attachment.csvText, {
        products: ctx.products,
        categories: ctx.categories,
        onExisting: c.csvMode ?? 'update',
      });
      if (!analysis.fatal.length && analysis.counts.create + analysis.counts.update > 0) {
        csvImport = {
          newCategories: analysis.newCategories,
          buildWith: (createdCategoryIds, newId) =>
            buildProducts(analysis, {
              products: ctx.products,
              categories: ctx.categories,
              createdCategoryIds,
              newId,
              now: ctx.now ?? new Date(),
            }),
        };
      }
    }
  }

  return { patches, saves, csvImport };
}

// ---------- Exportación CSV (segura contra inyección de fórmulas CWE-1236) ----------

const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]/;

export function safeCsvValue(raw: string): string {
  const s = stripCtrl(raw, 2000);
  return FORMULA_PREFIX.test(s) ? `'${s}` : s;
}

export function reportToCsv(report: AdminReport): string {
  const rows: string[][] = [];
  if (report.columns.length) rows.push(report.columns.map(safeCsvValue));
  for (const r of report.rows) rows.push(r.map(safeCsvValue));
  if (rows.length === 0 && report.summaryLines.length) {
    rows.push(['Resumen']);
    for (const line of report.summaryLines) rows.push([safeCsvValue(line)]);
  }
  return '\uFEFF' + toCsv(rows, ';');
}

export function reportFileName(report: AdminReport, ext: 'csv' | 'pdf'): string {
  const base = slugify(report.title || 'reporte') || 'reporte';
  const date = report.generatedAt || new Date().toISOString().slice(0, 10);
  return `${base}-${date}.${ext}`;
}

// ---------- Generador PDF 1.4 puro (sin dependencias, WinAnsi español) ----------

/** Convierte texto Unicode a bytes WinAnsi (Latin1 + €) y escapa caracteres PDF. */
function pdfTextLiteral(raw: string): string {
  let out = '(';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    const code = ch.charCodeAt(0);
    if (ch === '(' || ch === ')' || ch === '\\') {
      out += `\\${ch}`;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code === 0x20ac) {
      out += '\\200'; // € en WinAnsi
    } else if (code === 0x2014 || code === 0x2013) {
      out += '-';
    } else if (code === 0x2022) {
      out += '\\225'; // bullet en WinAnsi
    } else if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += ' ';
    }
  }
  return out + ')';
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = stripCtrl(text, 600).replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.slice(0, maxChars);
      if (w.length > maxChars) {
        lines.push(cur);
        cur = w.slice(maxChars);
      }
      continue;
    }
    if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w.slice(0, maxChars);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function reportToPdfBytes(report: AdminReport, storeName = 'Tienda'): Uint8Array {
  const PAGE_W = 595;
  const PAGE_H = 842;
  const M = 40;
  const CONTENT_W = PAGE_W - M * 2;
  const FOOTER_Y = 34;

  const pages: string[] = [];
  let cmds: string[] = [];
  let y = PAGE_H - 46;

  const startPage = (isFirst: boolean) => {
    cmds = [];
    // Encabezado superior
    cmds.push('0.09 0.09 0.11 rg');
    cmds.push(`${M} ${PAGE_H - 64} ${CONTENT_W} ${isFirst ? 34 : 24} re f`);
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F2 ${isFirst ? 12 : 10} Tf ${M + 12} ${PAGE_H - 48} Td ${pdfTextLiteral(stripCtrl(storeName, 40))} Tj ET`);
    const dateTxt = report.generatedAt || new Date().toISOString().slice(0, 10);
    cmds.push(`BT /F1 9 Tf ${PAGE_W - M - 76} ${PAGE_H - 48} Td ${pdfTextLiteral(dateTxt)} Tj ET`);

    y = isFirst ? PAGE_H - 92 : PAGE_H - 82;
    if (isFirst) {
      cmds.push('0.09 0.09 0.11 rg');
      for (const line of wrapText(report.title || 'Reporte', 56)) {
        cmds.push(`BT /F2 16 Tf ${M} ${y} Td ${pdfTextLiteral(line)} Tj ET`);
        y -= 20;
      }
      if (report.subtitle) {
        cmds.push('0.35 0.35 0.40 rg');
        for (const line of wrapText(report.subtitle, 82)) {
          cmds.push(`BT /F1 10 Tf ${M} ${y} Td ${pdfTextLiteral(line)} Tj ET`);
          y -= 14;
        }
      }
      y -= 6;
    }
  };

  const flushPage = () => {
    pages.push(cmds.join('\n'));
  };

  const ensureSpace = (needed: number, repeatTableHeader?: () => void) => {
    if (y - needed >= FOOTER_Y + 20) return;
    flushPage();
    startPage(false);
    repeatTableHeader?.();
  };

  startPage(true);

  if (report.summaryLines.length) {
    for (const s of report.summaryLines) {
      const wrapped = wrapText(`• ${s}`, 86);
      ensureSpace(wrapped.length * 14 + 6);
      cmds.push('0.18 0.18 0.22 rg');
      for (const l of wrapped) {
        cmds.push(`BT /F1 10 Tf ${M} ${y} Td ${pdfTextLiteral(l)} Tj ET`);
        y -= 14;
      }
    }
    y -= 10;
  }

  const cols = report.columns;
  if (cols.length > 0) {
    const colW = CONTENT_W / cols.length;
    const maxColChars = Math.max(8, Math.floor((colW - 8) / 5.1));

    const drawHeader = () => {
      cmds.push('0.93 0.94 0.97 rg');
      cmds.push(`${M} ${y - 16} ${CONTENT_W} 20 re f`);
      cmds.push('0.09 0.09 0.11 rg');
      cols.forEach((col, i) => {
        const label = wrapText(col, maxColChars)[0] ?? '';
        const x = M + i * colW + 4;
        cmds.push(`BT /F2 8.5 Tf ${x.toFixed(1)} ${y - 10} Td ${pdfTextLiteral(label)} Tj ET`);
      });
      y -= 22;
    };

    ensureSpace(32);
    drawHeader();

    report.rows.forEach((row, rIdx) => {
      const cellLines = cols.map((_, cIdx) => wrapText(String(row[cIdx] ?? ''), maxColChars).slice(0, 3));
      const rowLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = rowLines * 11 + 7;
      ensureSpace(rowH, drawHeader);

      if (rIdx % 2 === 1) {
        cmds.push('0.97 0.97 0.98 rg');
        cmds.push(`${M} ${y - rowH + 4} ${CONTENT_W} ${rowH} re f`);
      }
      cmds.push('0.88 0.88 0.90 rg');
      cmds.push(`${M} ${y - rowH + 4} ${CONTENT_W} 0.5 re f`);

      cmds.push('0.15 0.15 0.18 rg');
      cellLines.forEach((lines, cIdx) => {
        const x = M + cIdx * colW + 4;
        lines.forEach((txt, lIdx) => {
          const ly = y - 8 - lIdx * 11;
          cmds.push(`BT /F1 8.5 Tf ${x.toFixed(1)} ${ly.toFixed(1)} Td ${pdfTextLiteral(txt)} Tj ET`);
        });
      });
      y -= rowH;
    });
  }

  flushPage();

  // Ensamblar objetos PDF 1.4 con numeración de páginas
  const totalPages = pages.length;
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // 1
  const pagesId = addObj(''); // 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  pages.forEach((streamBody, idx) => {
    const footer = `0.45 0.45 0.50 rg\nBT /F1 8 Tf ${M} 22 Td ${pdfTextLiteral(`Página ${idx + 1} de ${totalPages}`)} Tj ET`;
    const fullStream = `${streamBody}\n${footer}`;
    const contentId = addObj(`<< /Length ${fullStream.length} >>\nstream\n${fullStream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

export { categoryKey, uniqueSlug };
