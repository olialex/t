import type {
  AdminProduct, ChangeEvent, Connection, Order, OrderStatus, ProductPatch, Session, TenantInfo,
} from './types.ts';
import type { TeamMember } from '../lib/server/team-api.ts';
import type { Category, Collection, StoreConfig, Storefront } from '../types.ts';
import { RepoError, createEmitter, type AdminRepo } from './repo.ts';
import { demoStorefront } from '../lib/data/demo.ts';
import { applySlugChange, uniqueSlug } from '../lib/products-admin.ts';
import { isOfferExpired } from '../lib/filters.ts';
import { canMove, orderTotal } from '../lib/orders-admin.ts';
import { makeOrderCode } from '../lib/whatsapp.ts';
import { normalizeMerchandising } from '../lib/merchandising.ts';

/**
 * REPOSITORIO LOCAL (DEMO)
 * Guarda todo en localStorage. Sirve para ver y probar el panel completo sin Supabase,
 * y para las pruebas automáticas. Simula el tiempo real entre pestañas con BroadcastChannel.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface Bus {
  post(message: unknown): void;
  listen(cb: (message: unknown) => void): () => void;
}

interface State {
  tenant: TenantInfo;
  role: Session['role'];
  signedIn: boolean;
  config: StoreConfig;
  categories: Category[];
  collections: Collection[];
  products: AdminProduct[];
  orders: Order[];
}

export interface LocalOptions {
  storage: KeyValueStorage;
  bus?: Bus;
  now?: () => Date;
  uid?: () => string;
  key?: string;
  /** Latencia simulada en ms (solo para sentir la interfaz; 0 en pruebas). */
  latency?: number;
}

const DAY = 86_400_000;

export function seedState(now: Date, store: Storefront = demoStorefront()): State {
  const stocks = [24, 3, 12, 0, 8, 40, 2, 0, 15, 30, 9, 21];
  const products: AdminProduct[] = store.products.map((p, i) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    subtitle: p.subtitle,
    description: p.description,
    sku: `SKU-${String(i + 1).padStart(3, '0')}`,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    categoryId: p.categoryId,
    stock: p.id === 'cuaderno-tapa-dura' ? null : (stocks[i] ?? 10),
    active: true,
    badge: p.badge,
    images: p.gallery,
    options: p.options ?? [],
    specs: p.specs ?? [],
    related: p.related ?? [],
    position: i + 1,
    updatedAt: new Date(now.getTime() - (i + 1) * 3_600_000).toISOString(),
    createdAt: p.createdAt,
  }));

  const names = ['María G.', 'Luis P.', 'Andrea R.', 'Carlos M.', 'Sofía T.', 'José A.', 'Daniela C.', 'Pedro L.'];
  const statuses: OrderStatus[] = ['pending', 'confirmed', 'paid', 'completed', 'pending', 'cancelled', 'completed', 'confirmed'];
  const orders: Order[] = names.map((customer, i) => {
    const a = products[(i * 2) % products.length]!;
    const b = products[(i * 3 + 1) % products.length]!;
    const items = [
      { productId: a.id, name: a.name, price: a.price, quantity: 1 + (i % 3), selections: {} },
      { productId: b.id, name: b.name, price: b.price, quantity: 1, selections: {} },
    ];
    return {
      id: `o${i + 1}`,
      code: `D${String(i + 1).padStart(2, '0')}K${i + 2}X`.slice(0, 6),
      customer,
      fulfillment: i % 2 ? 'Delivery' : 'Retiro en tienda',
      items,
      total: orderTotal(items),
      status: statuses[i]!,
      createdAt: new Date(now.getTime() - (i * 0.8 * DAY + i * 3_600_000)).toISOString(),
    };
  });

  return {
    tenant: { id: 'demo-tenant', slug: 'demo', plan: 'basic' },
    role: 'owner',
    signedIn: false,
    config: store.config,
    categories: store.categories,
    collections: store.collections,
    products,
    orders,
  };
}

/** Datos guardados con una versión anterior: se completan los campos nuevos sin perder nada. */
function migrate(state: State): State {
  const demo = demoStorefront();
  state.collections ??= demo.collections;
  state.config.home ??= demo.config.home;
  const rawTheme = state.config.theme as unknown as Record<string, unknown>;
  if (rawTheme.preset === 'night') state.config.theme.preset = 'dark';
  else if (rawTheme.preset !== 'dark') state.config.theme.preset = 'light';
  if (!state.config.theme.bgTone) {
    state.config.theme.bgTone = rawTheme.preset === 'warm' ? 'soft' : 'pure';
  }
  state.config.theme.cardStyle = state.config.theme.cardStyle === 'boxed' ? 'boxed' : 'classic';
  state.config.merchandising = normalizeMerchandising(state.config.merchandising);
  return state;
}

export function createLocalRepo(opts: LocalOptions): AdminRepo {
  const key = opts.key ?? 'listo_admin_demo_v1';
  const now = opts.now ?? (() => new Date());
  let counter = 0;
  const uid = opts.uid ?? (() => `id-${Date.now().toString(36)}-${(counter += 1)}`);
  const latency = opts.latency ?? 0;
  const wait = () => (latency ? new Promise<void>((r) => setTimeout(r, latency)) : Promise.resolve());

  let lastStamp = 0;
  /** Marca de tiempo SIEMPRE creciente, aunque dos cambios ocurran en el mismo milisegundo. */
  const stamp = () => {
    lastStamp = Math.max(now().getTime(), lastStamp + 1);
    return new Date(lastStamp).toISOString();
  };

  const load = (): State => {
    try {
      const raw = opts.storage.getItem(key);
      if (raw) return migrate(JSON.parse(raw) as State);
    } catch {
      /* datos dañados: se vuelve a sembrar */
    }
    return seedState(now());
  };
  const sweepExpiredOffers = (list: AdminProduct[], nowMs: number): { list: AdminProduct[]; changed: boolean } => {
    let changed = false;
    const next = list.map((p) => {
      if (typeof p.compareAtPrice === 'number' && p.compareAtPrice > p.price && isOfferExpired(p.offerEndsAt, nowMs)) {
        changed = true;
        const copy: AdminProduct = { ...p, price: p.compareAtPrice };
        delete copy.compareAtPrice;
        delete copy.offerEndsAt;
        return copy;
      }
      return p;
    });
    return { list: next, changed };
  };

  let state = load();
  {
    const swept = sweepExpiredOffers(state.products, now().getTime());
    if (swept.changed) state.products = swept.list;
  }
  let team: TeamMember[] = [{ userId: 'u1', email: 'dueno@demo.test', role: 'admin', createdAt: new Date().toISOString() }];
  const save = () => {
    opts.storage.setItem(key, JSON.stringify(state));
    opts.bus?.post({ type: 'changed', from: instanceId });
  };
  const instanceId = Math.random().toString(36).slice(2);

  const products = createEmitter<ChangeEvent<AdminProduct>>();
  const orders = createEmitter<ChangeEvent<Order>>();
  const configs = createEmitter<StoreConfig>();
  const connection = createEmitter<Connection>();

  // Tiempo real entre pestañas: al recibir aviso, relee y emite solo lo que cambió.
  opts.bus?.listen((msg) => {
    const m = msg as { type?: string; from?: string };
    if (m?.type !== 'changed' || m.from === instanceId) return;
    const next = load();
    diffEmit(state.products, next.products, (e) => products.emit(e));
    diffEmit(state.orders, next.orders, (e) => orders.emit(e));
    if (JSON.stringify(state.config) !== JSON.stringify(next.config)) configs.emit(next.config);
    state = next;
  });

  function diffEmit<T extends { id: string; updatedAt?: string; createdAt?: string }>(
    before: T[], after: T[], emit: (e: ChangeEvent<T>) => void,
  ) {
    const old = new Map(before.map((r) => [r.id, r]));
    for (const row of after) {
      const prev = old.get(row.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(row)) emit({ type: 'upsert', row });
      old.delete(row.id);
    }
    for (const id of old.keys()) emit({ type: 'delete', id });
  }

  const session = (): Session => ({
    userId: `user-${state.role}`,
    email: `${state.role}@demo.local`,
    role: state.role,
  });

  const repo: AdminRepo = {
    mode: 'local',

    async getSession() {
      await wait();
      return state.signedIn ? session() : null;
    },
    async signIn(email, password) {
      await wait();
      if (password !== 'demo') throw new RepoError('Correo o contraseña incorrectos. (En la demo la contraseña es "demo".)', 'auth');
      const e = email.trim().toLowerCase();
      state.role = e.startsWith('staff') ? 'staff' : e.startsWith('super') ? 'superadmin' : 'owner';
      state.signedIn = true;
      save();
      return session();
    },
    async signOut() {
      state.signedIn = false;
      save();
    },

    async getTenant() {
      await wait();
      return { ...state.tenant };
    },
    async getConfig() {
      await wait();
      return structuredClone(state.config);
    },
    async saveConfig(config) {
      await wait();
      state.config = structuredClone(config);
      save();
      configs.emit(structuredClone(state.config));
      return structuredClone(state.config);
    },
    subscribeConfig: (cb) => configs.on(cb),

    async listCategories() {
      return structuredClone(state.categories);
    },
    async listIcons() {
      // Demo: tres iconos de ejemplo para probar el selector sin Supabase.
      const d = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
      return [
        { slug: 'gorra', name: 'Gorra', svg: d('<path d="M4 16a8 8 0 0 1 16 0z"/><path d="M20 16h2"/>') },
        { slug: 'zapato', name: 'Zapato', svg: d('<path d="M3 17h18v-2l-5-2-3-5-3 2-5 2z"/>') },
        { slug: 'taza', name: 'Taza', svg: d('<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h2a2 2 0 0 1 0 4h-2"/>') },
      ];
    },
    async listFonts() {
      const { PLATFORM_FONTS_STORAGE_KEY, SEED_PLATFORM_FONTS, sanitizePlatformFont } = await import('../lib/fonts.ts');
      try {
        const raw = opts.storage.getItem(PLATFORM_FONTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.map(sanitizePlatformFont).filter((f): f is NonNullable<typeof f> => f !== null);
          }
        }
      } catch {
        /* fallback a las fuentes curadas */
      }
      return structuredClone(SEED_PLATFORM_FONTS);
    },
    async listCollections() {
      return structuredClone(state.collections);
    },
    async saveCollection(c) {
      await wait();
      const title = c.title.trim();
      if (title.length < 2) throw new RepoError('Escribe el nombre de la colección.', 'validation');
      const id = c.id ?? uniqueSlug(title, state.collections.map((x) => x.id));
      const prev = state.collections.find((x) => x.id === id);
      const saved: Collection = { ...(prev ?? { slug: id }), id, title, productIds: [...new Set(c.productIds)] };
      const i = state.collections.findIndex((x) => x.id === id);
      if (i === -1) state.collections.push(saved); else state.collections[i] = saved;
      save();
      return structuredClone(saved);
    },
    async deleteCollection(id) {
      await wait();
      state.collections = state.collections.filter((x) => x.id !== id);
      if (state.config.merchandising?.collectionRules?.[id]) {
        const nextRules = { ...state.config.merchandising.collectionRules };
        delete nextRules[id];
        state.config.merchandising = { ...state.config.merchandising, collectionRules: nextRules };
      }
      save();
    },

    async aiProductFromPhotos(input) {
      await wait();
      const baseName = input.current?.name?.trim() || input.hint.trim() || 'Camisa manga larga (demo)';
      const missing: string[] = [];
      if (!(input.current?.price && input.current.price > 0)) missing.push('precio');
      if (!input.current?.options?.length) missing.push('talla', 'color');
      return {
        product: {
          name: baseName,
          subtitle: 'Diseño práctico y listo para todos los días',
          description: `${baseName} pensado para combinar comodidad y presencia desde el primer uso.\n\nIdeal para el día a día. Datos de ejemplo generados en modo demo.`,
          seoTitle: `${baseName}`.slice(0, 60),
          seoDescription: `${baseName}: revisa detalles, fotos y pide directo por WhatsApp.`.slice(0, 155),
          imageAlt: `${baseName} — vista de producto`,
          brand: '',
          model: '',
          categoryId: input.current?.categoryId || input.categories[0]?.id || '',
          options: [{ name: 'Talla', values: ['S', 'M', 'L'] }],
          specs: [{ label: 'Uso recomendado', value: 'Diario' }],
          price: null,
          missing,
          confidence: 0.7,
        },
        warnings: ['Modo demo: la IA real solo funciona con Supabase y GEMINI_API_KEY.'],
        left: { scans: 99 },
      };
    },
    async aiAdminChat(input) {
      let res: Response;
      try {
        res = await fetch('/api/admin/assistant', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            tenantId: state.tenant.id,
            ...input,
            snapshot: {
              config: state.config,
              categories: state.categories,
              collections: state.collections,
              products: state.products,
              orders: state.orders,
            },
          }),
        });
      } catch {
        throw new RepoError('No se pudo conectar con el servidor. Revisa tu conexión.', 'network');
      }
      const json = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (res.ok && json.ok) {
        return {
          text: String(json.text ?? ''),
          ...(json.report ? { report: json.report } : {}),
          operations: Array.isArray(json.operations) ? json.operations : [],
          changes: Array.isArray(json.changes) ? json.changes : [],
        };
      }
      const code = res.status === 401 ? 'auth' : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'network' : 'validation';
      throw new RepoError(typeof json.message === 'string' ? json.message : typeof json.error === 'string' ? json.error : 'No se pudo completar la consulta.', code);
    },

    // Equipo (demo en memoria: no se guarda entre recargas)
    async teamList() { await wait(); return structuredClone(team); },
    async teamAdd(email) {
      await wait();
      const e = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new RepoError('Escribe un correo válido.', 'validation');
      if (team.some((m) => m.email === e)) throw new RepoError('Ese correo ya está en tu equipo.', 'validation');
      team.push({ userId: `u${team.length + 1}`, email: e, role: 'staff', createdAt: new Date().toISOString() });
      return { members: structuredClone(team), credentials: { email: e, password: 'demo-1234' } };
    },
    async teamRemove(userId) {
      await wait();
      team = team.filter((m) => m.userId !== userId || m.role === 'admin');
      return structuredClone(team);
    },
    async teamResetPassword(userId) {
      await wait();
      const m = team.find((x) => x.userId === userId);
      if (!m) throw new RepoError('Ese empleado ya no está en tu equipo.', 'not_found');
      return { email: m.email, password: 'demo-1234' };
    },

    async saveCategory(category) {
      await wait();
      const name = category.name.trim();
      if (name.length < 2) throw new RepoError('Escribe el nombre de la categoría.', 'validation');
      const id = category.id ?? uniqueSlug(name, state.categories.map((c) => c.id));
      const saved: Category = { ...category, id, name, parentId: category.parentId ?? null };
      const i = state.categories.findIndex((c) => c.id === id);
      if (i === -1) state.categories.push(saved);
      else state.categories[i] = saved;
      save();
      return structuredClone(saved);
    },
    async deleteCategory(id) {
      await wait();
      if (state.products.some((p) => p.categoryId === id)) {
        throw new RepoError('Esa categoría tiene productos. Muévelos a otra antes de borrarla.', 'validation');
      }
      if (state.categories.some((c) => c.parentId === id)) {
        throw new RepoError('Esa categoría tiene subcategorías. Bórralas o muévelas primero.', 'validation');
      }
      state.categories = state.categories.filter((c) => c.id !== id);
      save();
    },

    async listProducts() {
      await wait();
      const swept = sweepExpiredOffers(state.products, now().getTime());
      if (swept.changed) {
        state.products = swept.list;
        save();
      }
      return structuredClone(state.products);
    },
    async saveProduct(draft, opts) {
      await wait();
      const existing = draft.id ? state.products.find((p) => p.id === draft.id) : undefined;
      if (draft.id && !existing && !opts?.create) throw new RepoError('Ese producto ya no existe (¿lo borró otra persona?).', 'not_found');
      const hasValidOffer = typeof draft.compareAtPrice === 'number' && draft.compareAtPrice > draft.price;
      const base = {
        ...structuredClone(draft),
        subtitle: draft.subtitle || undefined,
        description: draft.description || undefined,
        sku: draft.sku || undefined,
        badge: draft.badge || undefined,
        compareAtPrice: hasValidOffer ? draft.compareAtPrice : undefined,
        offerEndsAt: hasValidOffer && draft.offerEndsAt ? draft.offerEndsAt : undefined,
      };
      let saved: AdminProduct;
      if (existing) {
        const taken = state.products.filter((p) => p.id !== existing.id).flatMap((p) => [p.slug, ...(p.previousSlugs ?? [])]);
        const { slug, previousSlugs } = applySlugChange(existing, draft.slug, taken);
        saved = { ...existing, ...base, id: existing.id, slug, previousSlugs, position: existing.position, updatedAt: stamp() };
        state.products[state.products.indexOf(existing)] = saved;
      } else {
        const id = draft.id ?? uid();
        saved = {
          ...base, id,
          slug: uniqueSlug(draft.slug || draft.name, state.products.flatMap((p) => [p.slug, ...(p.previousSlugs ?? [])])),
          position: opts?.position ?? Math.max(0, ...state.products.map((p) => p.position)) + 1,
          updatedAt: stamp(),
          createdAt: stamp(),
        };
        state.products.push(saved);
      }
      save();
      products.emit({ type: 'upsert', row: structuredClone(saved) });
      return structuredClone(saved);
    },
    async importProducts(items) {
      await wait();
      for (const item of items) {
        const i = state.products.findIndex((p) => p.id === item.id);
        const row = { ...structuredClone(item), updatedAt: stamp() };
        if (i === -1) state.products.push({ ...row, createdAt: row.createdAt ?? stamp() });
        else state.products[i] = row;
      }
      save();
      for (const item of items) products.emit({ type: 'upsert', row: structuredClone(state.products.find((p) => p.id === item.id)!) });
    },
    async patchProducts(updates) {
      await wait();
      const out: AdminProduct[] = [];
      for (const { id, patch } of updates) {
        const i = state.products.findIndex((p) => p.id === id);
        if (i === -1) continue;
        const cur = state.products[i]!;
        const merged: AdminProduct = { ...cur, ...(patch as ProductPatch), updatedAt: stamp() };
        // `undefined` en el parche significa "quitar" (p. ej. quitar el precio anterior).
        for (const k of Object.keys(patch) as (keyof ProductPatch)[]) if (patch[k] === undefined) delete (merged as unknown as Record<string, unknown>)[k];
        state.products[i] = merged;
        out.push(merged);
      }
      save();
      for (const row of out) products.emit({ type: 'upsert', row: structuredClone(row) });
      return structuredClone(out);
    },
    async deleteProducts(ids) {
      await wait();
      const set = new Set(ids);
      state.products = state.products.filter((p) => !set.has(p.id));
      save();
      for (const id of ids) products.emit({ type: 'delete', id });
    },
    subscribeProducts: (cb) => products.on(cb),

    async listOrders() {
      await wait();
      return structuredClone(state.orders);
    },
    async setOrderStatus(id, status) {
      await wait();
      const o = state.orders.find((x) => x.id === id);
      if (!o) throw new RepoError('El pedido no existe.', 'not_found');
      if (o.status !== status && !canMove(o.status, status)) {
        throw new RepoError('No se puede pasar el pedido a ese estado.', 'validation');
      }
      o.status = status;
      save();
      orders.emit({ type: 'upsert', row: structuredClone(o) });
      return structuredClone(o);
    },
    subscribeOrders: (cb) => orders.on(cb),

    async uploadImage(blob) {
      await wait();
      // En la demo la imagen se guarda como data URL (en Supabase será un archivo en Storage).
      const buf = await blob.arrayBuffer();
      let binary = '';
      new Uint8Array(buf).forEach((b) => (binary += String.fromCharCode(b)));
      return `data:${blob.type || 'image/webp'};base64,${btoa(binary)}`;
    },

    onConnection(cb) {
      const off = connection.on(cb);
      cb('live');
      return off;
    },

    demo: {
      async setPlan(plan) {
        state.tenant.plan = plan;
        save();
      },
      async setRole(role) {
        state.role = role;
        save();
      },
      async simulateOrder() {
        const pool = state.products.filter((p) => p.active && (p.stock === null || p.stock > 0));
        if (pool.length === 0) throw new RepoError('No hay productos activos con stock para simular un pedido.', 'validation');
        const firstIdx = Math.floor(now().getTime() / 1000) % pool.length;
        const picks = pool.length === 1
          ? [pool[0]!]
          : [pool[firstIdx]!, pool[(firstIdx + (pool.length > 3 ? 3 : 1)) % pool.length]!];
        const items = picks.map((p, i) => ({ productId: p.id, name: p.name, price: p.price, quantity: 1 + i, selections: {} }));
        const order: Order = {
          id: uid(), code: makeOrderCode(), customer: ['Valeria S.', 'Miguel D.', 'Rosa N.'][Math.floor(Math.random() * 3)]!,
          fulfillment: 'Delivery', items, total: orderTotal(items), status: 'pending', createdAt: stamp(),
        };
        state.orders.unshift(order);
        save();
        orders.emit({ type: 'upsert', row: structuredClone(order) });
        return structuredClone(order);
      },
      async reset() {
        state = seedState(now());
        save();
      },
    },
  };
  return repo;
}
