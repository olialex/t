import { createClient } from '@supabase/supabase-js';
import type { AdminProduct, Order } from '../../admin/types.ts';
import type { Category, Collection, StoreConfig } from '../../types.ts';
import {
  MAX_ADMIN_CSV_BYTES,
  MAX_ADMIN_PROMPT_PRODUCTS,
  buildAdminAssistantPrompt,
  resolveAdminOperations,
  sanitizeAdminTurns,
  stripCtrl,
  type AdminAttachmentInput,
  type AdminReport,
  type ParsedAdminReply,
  type RawAdminOperation,
  type ResolvedAdminChange,
} from '../ai/admin-assistant.ts';
import type { ChatTurn } from '../ai/gemini.ts';
import { analyzeImport } from '../product-import.ts';
import {
  categoryFromRow,
  collectionFromRow,
  configFromRows,
  orderFromRow,
  productFromRow,
} from '../data/db-map.ts';
import { demoStorefront } from '../data/demo.ts';
import { bearerToken } from './tenants-api.ts';

/**
 * LÓGICA DE SERVIDOR PARA EL COPILOTO IA DEL ADMINISTRADOR
 * - En Supabase: autentica Bearer JWT, verifica dueño o superadmin del tenantId y lee el estado real desde DB.
 * - En modo local/demo (cuando no existe Supabase configurado): acepta snapshot de demo-tenant y aplica rate limit.
 * - Nunca ejecuta cambios en DB automáticamente: solo propone `changes` validados para confirmación del admin.
 */

export interface AdminAiContextData {
  config: StoreConfig;
  categories: Category[];
  collections: Collection[];
  products: AdminProduct[];
  orders: Order[];
}

export interface AdminAiDb {
  userFromToken(token: string): Promise<{ id: string } | null>;
  isTenantAdmin(userId: string, tenantId: string): Promise<boolean>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  loadContext(tenantId: string): Promise<AdminAiContextData | null>;
  bumpUsage?(tenantId: string, tokensIn: number, tokensOut: number): Promise<void>;
}

export interface AdminAiGenerator {
  generate(args: { systemPrompt: string; turns: ChatTurn[] }): Promise<
    ParsedAdminReply & { tokensIn: number; tokensOut: number }
  >;
}

export interface AdminAiHttpResult {
  status: number;
  body:
    | {
        ok: true;
        text: string;
        report?: AdminReport;
        operations: RawAdminOperation[];
        changes: ResolvedAdminChange[];
      }
    | { ok: false; error: string; message: string };
}

const UUID = /^[0-9a-f-]{32,36}$/i;

const fail = (status: number, error: string, message: string): AdminAiHttpResult => ({
  status,
  body: { ok: false, error, message },
});

function sanitizeAttachment(raw: unknown): AdminAttachmentInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { fileName?: unknown; csvText?: unknown };
  if (typeof r.csvText !== 'string' || !r.csvText.trim()) return null;
  if (r.csvText.length > MAX_ADMIN_CSV_BYTES) return null;
  const fileName = stripCtrl(typeof r.fileName === 'string' ? r.fileName : 'archivo.csv', 80) || 'archivo.csv';
  return { fileName, csvText: r.csvText };
}

function sanitizeDemoSnapshot(raw: unknown): AdminAiContextData | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const demo = demoStorefront('demo');
  const config = s.config && typeof s.config === 'object' ? (s.config as StoreConfig) : demo.config;
  const categories = Array.isArray(s.categories) ? (s.categories as Category[]).slice(0, 200) : demo.categories;
  const collections = Array.isArray(s.collections) ? (s.collections as Collection[]).slice(0, 100) : demo.collections;
  const products = Array.isArray(s.products) ? (s.products as AdminProduct[]).slice(0, MAX_ADMIN_PROMPT_PRODUCTS) : [];
  const orders = Array.isArray(s.orders) ? (s.orders as Order[]).slice(0, 150) : [];
  return { config, categories, collections, products, orders };
}

export async function handleAdminAssistantRequest(args: {
  db: AdminAiDb | null;
  ai: AdminAiGenerator;
  authorization: string | null | undefined;
  body: unknown;
  allowRate: (key: string) => boolean;
  clientIp: string;
}): Promise<AdminAiHttpResult> {
  const b = (args.body && typeof args.body === 'object' ? args.body : {}) as Record<string, unknown>;
  const turns = sanitizeAdminTurns(b.messages);
  if (!turns) return fail(400, 'bad_request', 'Escribe tu instrucción o pregunta.');

  if (b.attachment !== undefined && b.attachment !== null) {
    const rawAtt = b.attachment as { csvText?: unknown };
    if (typeof rawAtt?.csvText === 'string' && rawAtt.csvText.length > MAX_ADMIN_CSV_BYTES) {
      return fail(413, 'file_too_large', 'El archivo CSV supera el límite de 2 MB.');
    }
  }
  const attachment = sanitizeAttachment(b.attachment);

  let tenantId = 'demo-tenant';
  let ctx: AdminAiContextData | null = null;
  let rateKey = `demo|${args.clientIp || 'local'}`;

  if (args.db) {
    const token = bearerToken(args.authorization);
    const user = token ? await args.db.userFromToken(token) : null;
    if (!user) return fail(401, 'auth', 'Tu sesión expiró. Inicia sesión otra vez.');

    const tid = typeof b.tenantId === 'string' && UUID.test(b.tenantId) ? b.tenantId : null;
    if (!tid) return fail(422, 'bad_tenant', 'Comercio no válido.');

    const isOwner = await args.db.isTenantAdmin(user.id, tid);
    const isSuper = isOwner ? true : await args.db.isPlatformAdmin(user.id);
    if (!isSuper) return fail(403, 'forbidden', 'Solo el administrador de la tienda puede usar este chat.');

    tenantId = tid;
    rateKey = `${tid}|${user.id}`;
    if (!args.allowRate(rateKey)) {
      return fail(429, 'rate_limit', 'Has enviado muchas consultas seguidas. Espera un momento.');
    }

    ctx = await args.db.loadContext(tid);
    if (!ctx) return fail(404, 'not_found', 'No se encontró la información de la tienda.');
  } else {
    // Modo local demo sin Supabase: solo opera sobre el tenant demo en el snapshot enviado.
    if (b.tenantId !== 'demo-tenant') {
      return fail(503, 'not_configured', 'El servidor no tiene Supabase configurado todavía.');
    }
    if (!args.allowRate(rateKey)) {
      return fail(429, 'rate_limit', 'Has enviado muchas consultas seguidas. Espera un momento.');
    }
    ctx = sanitizeDemoSnapshot(b.snapshot);
    if (!ctx) return fail(400, 'bad_request', 'Falta el contexto de la tienda.');
  }

  const systemPrompt = buildAdminAssistantPrompt({
    ...ctx,
    attachment,
  });

  const generated = await args.ai.generate({ systemPrompt, turns });

  let csvCounts: { create: number; update: number; error: number } | undefined;
  if (attachment) {
    const csvAnalysis = analyzeImport(attachment.csvText, {
      products: ctx.products,
      categories: ctx.categories,
      onExisting: 'update',
    });
    if (!csvAnalysis.fatal.length) {
      csvCounts = {
        create: csvAnalysis.counts.create,
        update: csvAnalysis.counts.update,
        error: csvAnalysis.counts.error,
      };
    }
  }

  const changes = resolveAdminOperations(generated.operations, {
    products: ctx.products,
    categories: ctx.categories,
    hasCsvAttachment: !!attachment,
    csvCounts,
    money: ctx.config.money,
  });

  if (args.db?.bumpUsage) {
    void args.db.bumpUsage(tenantId, generated.tokensIn, generated.tokensOut).catch((err) => {
      console.error('[admin-assistant] no se pudo anotar el consumo', err);
    });
  }

  const replyText =
    generated.text ||
    (changes.length
      ? 'Preparé estos cambios propuestos. Revísalos y pulsa «Aplicar cambios» para confirmarlos.'
      : generated.report
        ? `Aquí tienes el reporte «${generated.report.title}» listo para descargar.`
        : 'No pude generar una respuesta clara. Intenta reformular tu pedido.');

  return {
    status: 200,
    body: {
      ok: true,
      text: replyText,
      ...(generated.report ? { report: generated.report } : {}),
      operations: generated.operations,
      changes,
    },
  };
}

export function createAdminAiDb(url: string, serviceKey: string): AdminAiDb {
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const failErr = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };

  return {
    async userFromToken(token) {
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id };
    },
    async isPlatformAdmin(userId) {
      const { data, error } = await sb.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle();
      failErr('platform_admins', error);
      return !!data;
    },
    async isTenantAdmin(userId, tenantId) {
      const { data, error } = await sb
        .from('tenant_members')
        .select('user_id')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .eq('role', 'admin')
        .eq('status', 'active')
        .maybeSingle();
      failErr('tenant_members', error);
      return !!data;
    },
    async loadContext(tenantId) {
      const { data: tenantRow, error: tErr } = await sb
        .from('tenants')
        .select('id, slug, name')
        .eq('id', tenantId)
        .maybeSingle();
      failErr('tenants', tErr);
      if (!tenantRow) return null;

      const [settingsRes, rateRes, catsRes, colsRes, linksRes, prodsRes, ordersRes] = await Promise.all([
        sb.from('tenant_settings').select('*').eq('tenant_id', tenantId).maybeSingle(),
        sb.rpc('get_effective_rate', { p_tenant_id: tenantId }),
        sb.from('categories').select('*').eq('tenant_id', tenantId).order('sort_order').order('name'),
        sb.from('collections').select('*').eq('tenant_id', tenantId).order('sort_order').order('name'),
        sb.from('product_collections').select('collection_id, product_id').eq('tenant_id', tenantId),
        sb
          .from('products')
          .select('*, product_images(*)')
          .eq('tenant_id', tenantId)
          .order('sort_order')
          .order('created_at')
          .limit(MAX_ADMIN_PROMPT_PRODUCTS),
        sb
          .from('orders')
          .select('*, order_items(*)')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      failErr('tenant_settings', settingsRes.error);
      failErr('categories', catsRes.error);
      failErr('collections', colsRes.error);
      failErr('products', prodsRes.error);
      failErr('orders', ordersRes.error);

      const r = Array.isArray(rateRes.data) ? rateRes.data[0] : rateRes.data;
      const rateInfo = r ? { rate: r.rate == null ? null : Number(r.rate), origin: r.origin, date: r.rate_date } : null;
      const config = configFromRows({
        slug: String(tenantRow.slug),
        tenantName: String(tenantRow.name ?? tenantRow.slug),
        settings: settingsRes.data,
        rate: rateInfo,
        defaults: demoStorefront(String(tenantRow.slug)).config,
      });

      const categories = (catsRes.data ?? []).map((c) => categoryFromRow(c as Record<string, unknown>));
      const links = linksRes.data ?? [];
      const collections = (colsRes.data ?? []).map((c) =>
        collectionFromRow(
          c as Record<string, unknown>,
          links.filter((l) => l.collection_id === c.id).map((l) => String(l.product_id)),
        ),
      );
      const products = (prodsRes.data ?? []).map((p) => productFromRow(p as Record<string, unknown>, url));
      const orders = (ordersRes.data ?? []).map((o) => orderFromRow(o as Record<string, unknown>));

      return { config, categories, collections, products, orders };
    },
    async bumpUsage(tenantId, tokensIn, tokensOut) {
      await sb.rpc('ai_bump_usage', {
        p_tenant: tenantId,
        p_audience: 'admin',
        p_in: tokensIn,
        p_out: tokensOut,
      });
    },
  };
}
