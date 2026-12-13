import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminProduct, ChangeEvent, Connection, Order, OrderStatus, Session, TenantInfo,
} from './types.ts';
import type { Category, Collection } from '../types.ts';
import { RepoError, createEmitter, type AdminRepo, type PhotoAssistResult, type TeamCredentials } from './repo.ts';
import type { TeamMember } from '../lib/server/team-api.ts';
import { uniqueSlug } from '../lib/products-admin.ts';
import { applyPatch } from './sync-actions.ts';
import { demoStorefront } from '../lib/data/demo.ts';
import {
  ASSETS_BUCKET, PRODUCT_BUCKET, categoryFromRow, collectionFromRow, configFromRows, orderFromRow, panelPlan,
  productFromRow, productToRow, settingsFromConfig, type RateInfo,
} from '../lib/data/db-map.ts';

/**
 * REPOSITORIO SUPABASE (tu esquema real)
 * Las tablas y columnas están traducidas en lib/data/db-map.ts; aquí solo se hacen las peticiones.
 * La seguridad real NO está aquí: la hacen tus políticas RLS y funciones en la base de datos.
 * Este código manda las peticiones con la sesión del usuario (clave anon).
 */

interface Options {
  url: string;
  anonKey: string;
  tenantSlug: string;
}

type Row = Record<string, any>;

const PRODUCT_SELECT = '*, product_images(*)';
const ORDER_SELECT = '*, order_items(*)';
const PAGE = 1000; // PostgREST devuelve máximo 1000 filas por petición
const CHUNK = 200; // productos por llamada a save_products (el límite de la función es 500)

/**
 * Traduce un error de Supabase a un RepoError con el tipo correcto. Importa porque la cola de cambios
 * decide con él: 'network' = se reintenta más tarde · cualquier otro = el servidor dijo que no, se descarta.
 *   - Sin `code`  -> la petición ni llegó (sin internet, CORS, caída): temporal.
 *   - Con `code`  -> el servidor respondió con un rechazo definitivo.
 */
export const explain = (error: { message: string; code?: string } | null): RepoError => {
  const code = error?.code;
  const msg = error?.message ?? '';
  if (code === '42501' || msg === 'forbidden') return new RepoError('No tienes permiso para hacer eso.', 'forbidden');
  if (code === 'PGRST116' || msg === 'not_found') return new RepoError('Ese elemento ya no existe (¿lo borró otra persona?).', 'not_found');
  if (/Transicion de estado/i.test(msg)) return new RepoError('Ese cambio de estado del pedido no está permitido.', 'validation');
  if (code === '23505') return new RepoError('Ya existe algo con ese nombre o enlace.', 'validation');
  if (code && /^23/.test(code)) return new RepoError('Ese dato no es válido o ya existe.', 'validation');
  if (code) return new RepoError('El servidor no aceptó el cambio.', 'validation');
  return new RepoError('No se pudo completar la acción. Revisa tu conexión.', 'network');
};

export function createSupabaseRepo(opts: Options): AdminRepo {
  const sb: SupabaseClient = createClient(opts.url, opts.anonKey);
  let tenant: (TenantInfo & { name: string; dbPlan: string }) | null = null;
  let raw: { content: Row; theme: Row } = { content: {}, theme: {} };
  let lastRate: RateInfo | null = null;
  const connection = createEmitter<Connection>();

  const tenantId = async () => (await repo.getTenant()).id;
  const defaults = () => demoStorefront(opts.tenantSlug).config;

  /** Lee todas las filas aunque sean más de 1000 (de a páginas). */
  async function fetchAll(build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await build(from, from + PAGE - 1);
      if (error) throw explain(error);
      out.push(...(data ?? []));
      if (!data || data.length < PAGE) return out;
    }
  }

  const loadProduct = async (id: string): Promise<AdminProduct | null> => {
    const { data } = await sb.from('products').select(PRODUCT_SELECT).eq('id', id).maybeSingle();
    return data ? productFromRow(data, opts.url) : null;
  };
  const loadProducts = async (ids: string[]): Promise<AdminProduct[]> => {
    if (!ids.length) return [];
    const { data, error } = await sb.from('products').select(PRODUCT_SELECT).in('id', ids);
    if (error) throw explain(error);
    return (data ?? []).map((r: Row) => productFromRow(r, opts.url));
  };
  const loadOrder = async (id: string): Promise<Order | null> => {
    const { data } = await sb.from('orders').select(ORDER_SELECT).eq('id', id).maybeSingle();
    return data ? orderFromRow(data) : null;
  };

  async function saveRows(rows: AdminProduct[]) {
    const tid = await tenantId();
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await sb.rpc('save_products', { p_tenant_id: tid, p_rows: rows.slice(i, i + CHUNK).map((p) => productToRow(p, opts.url)) });
      if (error) throw explain(error);
    }
  }

  /** Suscripción Realtime filtrada por tienda. Devuelve la función para cancelar. */
  function listen<T>(table: string, load: (id: string) => Promise<T | null>, cb: (e: ChangeEvent<T>) => void) {
    let channel: ReturnType<typeof sb.channel> | null = null;
    let cancelled = false;
    void tenantId().then((id) => {
      if (cancelled) return;
      channel = sb
        .channel(`${table}:${id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table, filter: `tenant_id=eq.${id}` }, (payload: any) => {
          if (payload.eventType === 'DELETE') return cb({ type: 'delete', id: payload.old.id });
          // El evento no trae las imágenes ni los renglones del pedido: se vuelve a leer la fila completa.
          void load(payload.new.id).then((row) => {
            if (row && !cancelled) cb({ type: 'upsert', row });
          });
        })
        .subscribe((status: string) => {
          connection.emit(status === 'SUBSCRIBED' ? 'live' : status === 'CONNECTING' ? 'connecting' : 'offline');
        });
    });
    return () => {
      cancelled = true;
      if (channel) void sb.removeChannel(channel);
    };
  }

  /** Equipo: pasa por /api/team (servidor con clave de servicio). Va con tu sesión; el servidor comprueba que seas el dueño. */
  async function teamApi(body: object): Promise<{ members?: TeamMember[]; credentials?: TeamCredentials }> {
    return authedPost('/api/team', body);
  }

  /** POST con tu sesión a un endpoint del servidor; el servidor comprueba quién eres y que seas el dueño. */
  async function authedPost<T = Row>(path: string, body: object): Promise<T> {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new RepoError('Tu sesión expiró. Entra otra vez.', 'auth');
    let res: Response;
    try {
      res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ tenantId: await tenantId(), ...body }),
      });
    } catch {
      throw new RepoError('No se pudo conectar con el servidor. Revisa tu conexión.', 'network');
    }
    const json = (await res.json().catch(() => ({}))) as Row;
    if (res.ok && json.ok) return json as T;
    const code = res.status === 401 ? 'auth' : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'network' : 'validation';
    throw new RepoError(typeof json.error === 'string' ? json.error : 'No se pudo completar la acción.', code);
  }

  const repo: AdminRepo = {
    mode: 'supabase',

    async getSession() {
      const { data } = await sb.auth.getSession();
      const user = data.session?.user;
      if (!user) return null;
      // Rol en esta tienda (admin = dueño, staff = empleado).
      const { data: m } = await sb
        .from('tenant_members')
        .select('role, status, tenants!inner(slug, status)')
        .eq('user_id', user.id)
        .eq('tenants.slug', opts.tenantSlug)
        .maybeSingle();
      let role: Session['role'] | undefined = m && m.status === 'active' ? (m.role === 'admin' ? 'owner' : 'staff') : undefined;
      // El superadmin de la plataforma entra a cualquier tienda (aunque esté suspendida).
      if (!role) {
        const { data: isSuper } = await sb.rpc('is_platform_admin');
        if (isSuper === true) role = 'superadmin';
      }
      if (!role) return null;
      if (role !== 'superadmin') {
        const status = (m as Row | null)?.tenants?.status;
        if (status === 'suspended') throw new RepoError('Esta tienda está suspendida. Contacta a soporte.', 'forbidden');
        if (status === 'archived') throw new RepoError('Esta tienda está archivada. Contacta a soporte.', 'forbidden');
      }
      return { userId: user.id, email: user.email ?? '', role };
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new RepoError('Correo o contraseña incorrectos.', 'auth');
      const s = await repo.getSession();
      if (!s) {
        await sb.auth.signOut();
        throw new RepoError('Tu usuario no tiene acceso a este comercio.', 'forbidden');
      }
      return s;
    },
    async signOut() {
      await sb.auth.signOut();
    },

    async getTenant() {
      if (tenant) return tenant;
      const { data, error } = await sb.from('tenants').select('id, slug, name, plan, ai_plan').eq('slug', opts.tenantSlug).single();
      if (error || !data) throw new RepoError('No se encontró el comercio.', 'not_found');
      tenant = { id: data.id, slug: data.slug, plan: panelPlan(data.plan), name: data.name, dbPlan: data.plan, aiPlan: data.ai_plan === 'basic' || data.ai_plan === 'pro' ? data.ai_plan : 'off' };
      return tenant;
    },
    async getConfig() {
      const t = await repo.getTenant();
      const [settings, rate] = await Promise.all([
        sb.from('tenant_settings').select('*').eq('tenant_id', t.id).maybeSingle(),
        sb.rpc('get_effective_rate', { p_tenant_id: t.id }),
      ]);
      if (settings.error) throw explain(settings.error);
      const r = Array.isArray(rate.data) ? rate.data[0] : rate.data;
      lastRate = r ? { rate: r.rate == null ? null : Number(r.rate), origin: r.origin, date: r.rate_date } : null;
      raw = { content: settings.data?.content ?? {}, theme: settings.data?.theme ?? {} };
      return configFromRows({ slug: t.slug, tenantName: tenant!.name, settings: settings.data, rate: lastRate, defaults: defaults() });
    },
    async saveConfig(config) {
      const t = await repo.getTenant();
      const patch = settingsFromConfig(config, { premium: t.plan === 'premium', rawContent: raw.content, rawTheme: raw.theme });
      // La tasa es la oficial (la actualiza un proceso programado): el comercio nunca fija una propia.
      patch.rate_mode = 'auto';
      patch.manual_rate = null;
      const { data, error } = await sb.from('tenant_settings').update(patch).eq('tenant_id', t.id).select('*').single();
      if (error) throw explain(error);
      raw = { content: data.content ?? {}, theme: data.theme ?? {} };
      return configFromRows({ slug: t.slug, tenantName: tenant!.name, settings: data, rate: lastRate, defaults: defaults() });
    },
    subscribeConfig(cb) {
      let ch: ReturnType<typeof sb.channel> | null = null;
      let cancelled = false;
      void tenantId().then((id) => {
        if (cancelled) return;
        ch = sb
          .channel(`tenant-settings:${id}`)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tenant_settings', filter: `tenant_id=eq.${id}` }, (p: any) => {
            raw = { content: p.new.content ?? {}, theme: p.new.theme ?? {} };
            cb(configFromRows({ slug: tenant!.slug, tenantName: tenant!.name, settings: p.new, rate: lastRate, defaults: defaults() }));
          })
          .subscribe();
      });
      return () => { cancelled = true; if (ch) void sb.removeChannel(ch); };
    },

    async listCategories() {
      const { data, error } = await sb.from('categories').select('*').eq('tenant_id', await tenantId()).order('sort_order').order('name');
      if (error) throw explain(error);
      return (data ?? []).map(categoryFromRow) as Category[];
    },
    async listIcons() {
      const { data, error } = await sb.from('platform_icons').select('slug, name, svg').order('name');
      if (error) return []; // si la migración de iconos aún no se ejecutó, el panel sigue funcionando con los iconos básicos
      return (data ?? []).map((r: Row) => ({ slug: String(r.slug), name: String(r.name), svg: String(r.svg) }));
    },
    async listFonts() {
      const { SEED_PLATFORM_FONTS, sanitizePlatformFont } = await import('../lib/fonts.ts');
      const { data, error } = await sb.from('platform_fonts').select('id, name, family, category, source, url, format, created_at').order('name');
      if (error || !data?.length) return structuredClone(SEED_PLATFORM_FONTS);
      return data.map(sanitizePlatformFont).filter((f): f is NonNullable<typeof f> => f !== null);
    },
    async listCollections() {
      const tid = await tenantId();
      const [cols, links] = await Promise.all([
        sb.from('collections').select('*').eq('tenant_id', tid).order('sort_order').order('name'),
        fetchAll((from, to) => sb.from('product_collections').select('collection_id, product_id').eq('tenant_id', tid).range(from, to)),
      ]);
      if (cols.error) throw explain(cols.error);
      return (cols.data ?? []).map((c: Row) =>
        collectionFromRow(c, links.filter((l) => l.collection_id === c.id).map((l) => String(l.product_id))),
      ) as Collection[];
    },
    async saveCollection(c) {
      const tid = await tenantId();
      const title = c.title.trim();
      if (title.length < 2) throw new RepoError('Escribe el nombre de la colección.', 'validation');
      const { data: found } = await sb.from('collections').select('id, slug').eq('tenant_id', tid);
      const others = (found ?? []).filter((r: Row) => r.id !== c.id);
      const current = (found ?? []).find((r: Row) => r.id === c.id);
      const id = c.id ?? crypto.randomUUID();
      const slug = current?.slug ?? uniqueSlug(title, others.map((r: Row) => r.slug));
      const up = await sb.from('collections').upsert({ id, tenant_id: tid, name: title, slug });
      if (up.error) throw explain(up.error);
      // Productos: se reemplazan los enlaces (borrar y volver a insertar los elegidos).
      const del = await sb.from('product_collections').delete().eq('collection_id', id);
      if (del.error) throw explain(del.error);
      const ids = [...new Set(c.productIds)];
      if (ids.length) {
        const ins = await sb.from('product_collections').insert(ids.map((pid) => ({ tenant_id: tid, collection_id: id, product_id: pid })));
        if (ins.error) throw explain(ins.error);
      }
      return collectionFromRow({ id, name: title, slug }, ids);
    },
    async deleteCollection(id) {
      const a = await sb.from('product_collections').delete().eq('collection_id', id);
      if (a.error) throw explain(a.error);
      const { error } = await sb.from('collections').delete().eq('id', id);
      if (error) throw explain(error);
    },

    async aiProductFromPhotos(input) {
      const r = await authedPost<{ product: PhotoAssistResult['product']; warnings: string[]; left: PhotoAssistResult['left'] }>('/api/product-from-photo', input);
      return { product: r.product, warnings: r.warnings ?? [], left: r.left };
    },
    async aiAdminChat(input) {
      const r = await authedPost<{ text: string; report?: import('../lib/ai/admin-assistant.ts').AdminReport; operations: import('../lib/ai/admin-assistant.ts').RawAdminOperation[]; changes: import('../lib/ai/admin-assistant.ts').ResolvedAdminChange[] }>('/api/admin/assistant', input);
      return {
        text: r.text ?? '',
        ...(r.report ? { report: r.report } : {}),
        operations: r.operations ?? [],
        changes: r.changes ?? [],
      };
    },

    async teamList() { return (await teamApi({ action: 'list' })).members ?? []; },
    async teamAdd(email) {
      const r = await teamApi({ action: 'add', email });
      return { members: r.members ?? [], credentials: r.credentials! };
    },
    async teamRemove(userId) { return (await teamApi({ action: 'remove', userId })).members ?? []; },
    async teamResetPassword(userId) { return (await teamApi({ action: 'reset-password', userId })).credentials!; },

    async saveCategory(c) {
      const tid = await tenantId();
      const name = c.name.trim();
      if (name.length < 2) throw new RepoError('Escribe el nombre de la categoría.', 'validation');
      const { data: found } = await sb.from('categories').select('id, slug').eq('tenant_id', tid);
      const others = (found ?? []).filter((r: Row) => r.id !== c.id);
      const current = (found ?? []).find((r: Row) => r.id === c.id);
      const row = {
        id: c.id ?? crypto.randomUUID(),
        tenant_id: tid,
        name,
        slug: current?.slug ?? uniqueSlug(name, others.map((r: Row) => r.slug)),
        parent_id: c.parentId ?? null,
      };
      const { error } = await sb.from('categories').upsert(row);
      if (error) throw explain(error);
      return { ...c, id: row.id, name, slug: row.slug, parentId: row.parent_id } as Category;
    },
    async deleteCategory(id) {
      const { error } = await sb.from('categories').delete().eq('id', id);
      if (error) throw new RepoError('No se pudo borrar. Revisa que no tenga subcategorías.', 'validation');
    },

    async listProducts() {
      const tid = await tenantId();
      await sb.rpc('expire_offers_due'); // cierra las ofertas vencidas antes de leer (no es grave si falla)
      const rows = await fetchAll((from, to) => sb.from('products').select(PRODUCT_SELECT).eq('tenant_id', tid).order('sort_order').order('created_at').range(from, to));
      return rows.map((r) => productFromRow(r, opts.url));
    },
    async saveProduct(draft, o) {
      const tid = await tenantId();
      const id = draft.id;
      if (!id) throw new RepoError('Falta el identificador del producto.', 'validation');
      let slug = draft.slug?.trim();
      if (!slug) {
        const { data: rows } = await sb.from('products').select('id, slug').eq('tenant_id', tid);
        const taken = ((rows ?? []) as Row[]).filter((r) => r.id !== id).map((r) => String(r.slug ?? '')).filter(Boolean);
        slug = uniqueSlug(draft.name, taken);
      }
      let base: AdminProduct | null = null;
      if (!o?.create) {
        base = await loadProduct(id);
        if (!base) throw new RepoError('Ese producto ya no existe (¿lo borró otra persona?).', 'not_found');
      }
      const previousSlugs = base && base.slug !== slug ? [...new Set([...(base.previousSlugs ?? []), base.slug])].filter((s) => s !== slug) : (base?.previousSlugs ?? []);
      const merged = {
        ...(base ?? {}),
        ...draft,
        id,
        slug,
        previousSlugs,
        position: base?.position ?? o?.position ?? 0,
        foreign: base?.foreign,
      } as AdminProduct;
      void tid;
      await saveRows([merged]);
      const saved = await loadProduct(id);
      if (!saved) throw new RepoError('No se pudo guardar el producto.', 'validation');
      return saved;
    },
    async patchProducts(updates) {
      const ids = [...new Set(updates.map((u) => u.id))];
      // Solo stock = ajuste de inventario (lo pueden hacer también los empleados con permiso; queda en el historial).
      const stockOnly = updates.filter((u) => Object.keys(u.patch).length === 1 && typeof u.patch.stock === 'number');
      const full = updates.filter((u) => !stockOnly.includes(u));
      const tid = await tenantId();

      const adjusts = await Promise.all(stockOnly.map((u) => sb.rpc('adjust_stock', { p_tenant_id: tid, p_product_id: u.id, p_new_stock: u.patch.stock })));
      const bad = adjusts.find((r) => r.error);
      if (bad) throw explain(bad.error);

      if (full.length) {
        const current = new Map((await loadProducts([...new Set(full.map((u) => u.id))])).map((p) => [p.id, p]));
        const next: AdminProduct[] = [];
        for (const u of full) {
          const cur = next.find((p) => p.id === u.id) ?? current.get(u.id);
          if (!cur) continue;
          const merged = applyPatch(cur, u.patch as Partial<AdminProduct>);
          const i = next.findIndex((p) => p.id === u.id);
          if (i === -1) next.push(merged);
          else next[i] = merged;
        }
        await saveRows(next);
      }
      return loadProducts(ids);
    },
    async deleteProducts(ids) {
      const { error } = await sb.from('products').delete().eq('tenant_id', await tenantId()).in('id', ids);
      if (error) throw explain(error);
    },
    async importProducts(products) {
      await saveRows(products);
    },
    subscribeProducts: (cb) => listen('products', loadProduct, cb),

    async listOrders() {
      const { data, error } = await sb.from('orders').select(ORDER_SELECT).eq('tenant_id', await tenantId()).order('created_at', { ascending: false }).limit(500);
      if (error) throw explain(error);
      return (data ?? []).map((r: Row) => orderFromRow(r));
    },
    async setOrderStatus(id, status: OrderStatus) {
      const { data, error } = await sb.from('orders').update({ status }).eq('id', id).select(ORDER_SELECT).single();
      if (error) throw explain(error);
      return orderFromRow(data);
    },
    subscribeOrders: (cb) => listen('orders', loadOrder, cb),

    async uploadImage(blob, fileName, kind = 'product') {
      // Carpeta = id de la tienda (lo exigen tus políticas de Storage) + una carpeta única por archivo.
      // El nombre limpio (camiseta-basica-1.webp) ayuda al SEO de imágenes.
      const bucket = kind === 'brand' ? ASSETS_BUCKET : PRODUCT_BUCKET;
      const path = `${await tenantId()}/${crypto.randomUUID()}/${fileName.replace(/[^a-z0-9.\-_]/gi, '_')}`;
      const { error } = await sb.storage.from(bucket).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (error) throw new RepoError('No se pudo subir la imagen (máximo 1 MB, formato WebP).', /size|mime|exceed/i.test(error.message) ? 'validation' : 'network');
      return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },

    onConnection(cb) {
      return connection.on(cb);
    },
  };
  return repo;
}
