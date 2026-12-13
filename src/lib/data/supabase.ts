import type { Storefront } from '../../types.ts';
import { demoStorefront } from './demo.ts';
import { categoryFromRow, collectionFromRow, configFromRows, productFromRow, type RateInfo } from './db-map.ts';
import { toStorefrontProduct } from '../products-admin.ts';
import { aggregateSoldCounts, attachSoldCounts, type OrderSalesRecord } from '../best-sellers.ts';
import { sortProductsByStrategyStable } from '../merchandising.ts';
import { usedLibSlugs } from '../svg.ts';
import { readEnv } from '../env.ts';

/**
 * ADAPTADOR DE LA TIENDA PÚBLICA CON TU SUPABASE.
 * Lee con la clave anon: tus políticas RLS solo dejan ver lo ACTIVO de tiendas ACTIVAS
 * (una tienda suspendida o archivada responde 404 sin que haga falta código extra).
 * Los nombres de tablas y columnas están traducidos en db-map.ts.
 * Si el comercio no existe devuelve null (la página muestra 404); si Supabase falla, se lanza el error.
 */

type Row = Record<string, any>;
const PAGE = 1000;

/** null = el comercio no existe. Cualquier otro fallo lanza error (no se muestra el demo con datos de otro). */
export async function fetchStorefront(slug: string): Promise<Storefront | null> {
  const url = readEnv('PUBLIC_SUPABASE_URL');
  const key = readEnv('PUBLIC_SUPABASE_ANON_KEY');
  if (!url || !key) return demoStorefront(slug);

  try {
    // Import dinámico: el cliente de Supabase nunca viaja al navegador.
    const { createClient } = await import('@supabase/supabase-js');
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: tenant, error: tErr } = await db.from('tenants').select('id, name, slug, plan').eq('slug', slug).maybeSingle();
    if (tErr) throw new Error(tErr.message);
    if (!tenant) return null;

    // Cierra las ofertas vencidas para que el precio mostrado sea el mismo que se cobra (si falla, no es grave).
    await db.rpc('expire_offers_due');

    const fetchAll = async (build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<Row[]> => {
      const out: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await build(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        out.push(...(data ?? []));
        if (!data || data.length < PAGE) return out;
      }
    };

    const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
    const fetchSoldCounts = async (): Promise<Map<string, number>> => {
      if (!serviceKey) return new Map();
      try {
        const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const rows = await fetchAll((from, to) =>
          adminDb
            .from('orders')
            .select('status, order_items(product_id, quantity)')
            .eq('tenant_id', tenant.id)
            .in('status', ['confirmed', 'paid', 'completed'])
            .range(from, to),
        );
        const records: OrderSalesRecord[] = rows.map((row) => ({
          status: typeof row.status === 'string' ? row.status : null,
          items: Array.isArray(row.order_items)
            ? row.order_items.map((it: Row) => ({
                productId: it?.product_id ? String(it.product_id) : null,
                quantity: Number(it?.quantity) || 0,
              }))
            : [],
        }));
        return aggregateSoldCounts(records);
      } catch {
        return new Map();
      }
    };

    const [cats, prods, cols, links, settings, rate, soldCounts] = await Promise.all([
      db.from('categories').select('id, name, slug, parent_id, sort_order').eq('tenant_id', tenant.id).order('sort_order').order('name'),
      fetchAll((from, to) =>
        db.from('products').select('*, product_images(path_full, path_thumb, alt, sort_order)').eq('tenant_id', tenant.id).eq('is_active', true).order('sort_order').order('created_at', { ascending: false }).range(from, to),
      ),
      db.from('collections').select('id, name, slug, sort_order').eq('tenant_id', tenant.id).order('sort_order').order('name'),
      fetchAll((from, to) => db.from('product_collections').select('collection_id, product_id').eq('tenant_id', tenant.id).range(from, to)),
      db.from('tenant_settings').select('whatsapp_number, rate_mode, manual_rate, show_bs, theme, content, ai_info, updated_at').eq('tenant_id', tenant.id).maybeSingle(),
      db.rpc('get_effective_rate', { p_tenant_id: tenant.id }),
      fetchSoldCounts(),
    ]);
    for (const res of [cats, cols, settings]) if (res.error) throw new Error(res.error.message);

    const r = Array.isArray(rate.data) ? rate.data[0] : rate.data;
    const rateInfo: RateInfo | null = r ? { rate: r.rate == null ? null : Number(r.rate), origin: r.origin, date: r.rate_date } : null;

    const config = configFromRows({ slug, tenantName: String(tenant.name ?? ''), settings: settings.data, rate: rateInfo, defaults: demoStorefront(slug).config });
    // El asistente es del plan premium (pro / max): si la tienda bajó de plan, deja de mostrarse aunque quedara activado.
    if (!['pro', 'max'].includes(String(tenant.plan))) config.assistant = { ...config.assistant, enabled: false };

    const mappedProducts = (prods as Row[]).map((row) => {
      const p = productFromRow(row, url);
      // Texto alternativo de las fotos: el del comerciante o, si falta, el nombre del producto.
      return toStorefrontProduct({ ...p, images: p.images.map((i) => ({ ...i, alt: i.alt || p.name })) });
    });
    const products = sortProductsByStrategyStable(attachSoldCounts(mappedProducts, soldCounts), {
      merchandising: config.merchandising,
    });
    const visible = new Set(products.map((p) => p.id));
    const collections = ((cols.data ?? []) as Row[]).map((c) => {
      const col = collectionFromRow(
        c,
        (links as Row[]).filter((l) => l.collection_id === c.id && visible.has(String(l.product_id))).map((l) => String(l.product_id)),
      );
      const rule = config.merchandising?.collectionRules?.[col.id];
      if (rule) col.merchandising = rule;
      return col;
    });

    const categories = ((cats.data ?? []) as Row[]).map(categoryFromRow);

    // Biblioteca de iconos SVG y fuentes de plataforma usadas por esta tienda (máx. 2 fuentes).
    const used = usedLibSlugs([
      ...Object.values(config.categoryVisuals ?? {}).map((v) => v.icon),
      ...config.highlights.map((h) => h.icon),
      ...(config.about.socials ?? []).map((s) => s.network),
      ...(config.footer.socials ?? []).map((s) => s.network),
    ]);
    const fontIds = [...new Set([config.theme.headingFont, config.theme.bodyFont].filter((id): id is string => !!id && !id.startsWith('system-')))];
    const [iconsRes, fontsRes] = await Promise.all([
      used.length ? db.from('platform_icons').select('slug, svg').in('slug', used) : Promise.resolve({ data: null }),
      fontIds.length ? db.from('platform_fonts').select('id, name, family, category, source, url, format').in('id', fontIds) : Promise.resolve({ data: null }),
    ]);
    const icons = iconsRes.data?.length
      ? Object.fromEntries((iconsRes.data as Row[]).map((r) => [String(r.slug), String(r.svg)]))
      : undefined;
    const fonts = fontsRes.data?.length
      ? (fontsRes.data as Row[]).map((r) => ({
          id: String(r.id),
          name: String(r.name),
          family: String(r.family),
          category: (r.category === 'serif' || r.category === 'display' || r.category === 'mono' ? r.category : 'sans') as import('../../types.ts').FontCategory,
          source: (r.source === 'file' ? 'file' : 'google') as 'google' | 'file',
          url: String(r.url),
          ...(r.format ? { format: r.format } : {}),
        }))
      : undefined;

    return { config, categories, products, collections, ...(icons ? { icons } : {}), ...(fonts ? { fonts } : {}) };
  } catch (error) {
    console.error('[storefront] Supabase falló:', error);
    throw error;
  }
}

/** Direcciones (slugs) de todas las tiendas: las usa robots.txt para listar sus mapas del sitio. */
export async function fetchTenantSlugs(): Promise<string[]> {
  const url = readEnv('PUBLIC_SUPABASE_URL');
  const key = readEnv('PUBLIC_SUPABASE_ANON_KEY');
  if (!url || !key) return [];
  const { createClient } = await import('@supabase/supabase-js');
  const db = createClient(url, key, { auth: { persistSession: false } });
  // La política RLS ya solo deja ver las tiendas activas (suspendidas y archivadas no se anuncian).
  const { data, error } = await db.from('tenants').select('slug').limit(1000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((r) => String(r.slug ?? '')).filter(Boolean);
}
