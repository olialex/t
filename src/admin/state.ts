import type { LibraryIcon } from '../lib/svg.ts';
import { deepClone } from '../lib/clone.ts';
import { derived, get, writable } from 'svelte/store';
import type { AdminProduct, Connection, Order, OrderStatus, ProductDraft, ProductPatch, Session, TenantInfo } from './types.ts';
import type { Category, Collection, StoreConfig } from '../types.ts';
import { RepoError, type AdminRepo } from './repo.ts';
import { createLocalRepo } from './repo-local.ts';
import { applyChange, applySlugChange, uniqueSlug } from '../lib/products-admin.ts';
import { can, sanitizeConfig } from '../lib/plans.ts';
import type { Feature } from './types.ts';
import { Outbox, type OutboxSnapshot, type QueuedAction } from '../lib/sync/outbox.ts';
import { attachBrowser, browserStorage, classifyRepoError } from '../lib/sync/browser.ts';
import { isRedundant, stableJson, type Held } from '../lib/sync/held.ts';
import { keyOf, mergePanel, overlayConfig, overlayOrders, overlayProducts, type ImportPayload, type SavePayload } from './sync-actions.ts';
import { isValidTenantSlug } from '../lib/urls.ts';
import { readEnv } from '../lib/env.ts';
import { deleteBlockedReason, productCounts, validateCategory } from '../lib/category-admin.ts';

/**
 * ESTADO DEL PANEL (compartido por todas las pantallas)
 *
 * Regla de oro: la pantalla NUNCA espera al servidor y NUNCA se redibuja sola por culpa de él.
 *
 *   pantalla = datos del servidor ("base") + cambios del usuario que aún no se han guardado ("cola")
 *
 *   1) El usuario cambia algo -> entra a la cola y se ve AL INSTANTE.
 *   2) La cola lo envía en segundo plano (sin internet espera; sobrevive a recargar la página).
 *   3) Si el servidor lo rechaza, el cambio sale de la cola y esa fila vuelve sola a su valor real.
 *   4) Lo que hacen otras personas llega por tiempo real pero se RETIENE: se aplica en la siguiente
 *      acción del usuario, al cambiar de pestaña o al pulsar "Actualizar". Nada se mueve mientras mira.
 */

/** Qué avisos del servidor se retienen. Pon `false` en uno para que ese tipo se aplique en vivo. */
export const HOLD = { products: true, orders: true, config: true };

export const repo = writable<AdminRepo | null>(null);
export const session = writable<Session | null>(null);
export const tenant = writable<TenantInfo | null>(null);
export const categories = writable<Category[]>([]);
export const collections = writable<Collection[]>([]);
/** Biblioteca de iconos SVG de la plataforma (para los selectores de icono). */
export const iconLibrary = writable<LibraryIcon[]>([]);
/** Biblioteca de fuentes de la plataforma (cargadas por Superadmin). */
export const fontLibrary = writable<import('../types.ts').PlatformFont[]>([]);
export const connection = writable<Connection>('connecting');
export const booting = writable(true);
/** Pedidos que llegaron mientras el panel estaba abierto y aún no se han visto. */
export const unseenOrders = writable(0);

// ---- Datos del servidor (base) ----
const productsBase = writable<AdminProduct[]>([]);
const ordersBase = writable<Order[]>([]);
const configBase = writable<StoreConfig | null>(null);

// ---- Cola ----
/** Estado de la cola para el indicador de la barra superior. */
export const sync = writable<OutboxSnapshot>({ actions: [], state: 'idle' });
const pending = writable<QueuedAction[]>([]);

// ---- Lo que ve la pantalla = base + cola ----
export const products = derived([productsBase, pending], ([b, p]) => overlayProducts(b, p));
export const orders = derived([ordersBase, pending], ([b, p]) => overlayOrders(b, p));
export const config = derived([configBase, pending], ([b, p]) => overlayConfig(b, p));

// ---- Avisos retenidos ----
type PanelHeld = Held<AdminProduct, Order, StoreConfig>;
const held = writable<PanelHeld[]>([]);
/** Cuántas novedades del servidor esperan. Si es > 0 el panel ofrece "Actualizar". */
export const heldCount = derived(held, (h) => h.length);

export interface Notice { id: number; kind: 'ok' | 'error'; text: string }
export const notices = writable<Notice[]>([]);
let noticeId = 0;
export function notify(text: string, kind: Notice['kind'] = 'ok') {
  const id = (noticeId += 1);
  notices.update((n) => [...n.slice(-2), { id, kind, text }]);
  setTimeout(() => notices.update((n) => n.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 2800);
}
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Algo salió mal. Inténtalo otra vez.');

/** ¿Puede el usuario actual usar esta función con el plan actual? (para mostrar u ocultar botones) */
export const allowed = derived([session, tenant], ([$s, $t]) => (feature: Feature) =>
  !!$s && !!$t && can($s, $t.plan, feature),
);

let unsubscribers: (() => void)[] = [];
let outbox: Outbox | null = null;
let teardownBrowser: (() => void) | null = null;
const countedOrders = new Set<string>();

/** Comercio que administra el panel: ?t=<slug> (superadmin entrando a una tienda) o PUBLIC_TENANT_SLUG. */
function chosenTenant(envSlug: string | undefined): string {
  if (typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search).get('t');
    if (isValidTenantSlug(q)) return q;
  }
  return envSlug ?? 'demo';
}

export async function createRepo(): Promise<AdminRepo> {
  const url = readEnv('PUBLIC_SUPABASE_URL');
  const anonKey = readEnv('PUBLIC_SUPABASE_ANON_KEY');
  if (url && anonKey) {
    const { createSupabaseRepo } = await import('./repo-supabase.ts');
    return createSupabaseRepo({
      url,
      anonKey,
      tenantSlug: chosenTenant(readEnv('PUBLIC_TENANT_SLUG')),
    });
  }
  const bus = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('listo-admin-demo') : undefined;
  return createLocalRepo({
    storage: localStorage,
    latency: 120,
    bus: bus && {
      post: (m) => bus.postMessage(m),
      listen: (cb) => {
        const h = (e: MessageEvent) => cb(e.data);
        bus.addEventListener('message', h);
        return () => bus.removeEventListener('message', h);
      },
    },
  });
}

export async function boot() {
  booting.set(true);
  try {
    const r = await createRepo();
    repo.set(r);
    const s = await r.getSession();
    session.set(s);
    if (s) await loadAll();
  } catch (e) {
    notify(errText(e), 'error');
  } finally {
    booting.set(false);
  }
}

export async function login(email: string, password: string) {
  const r = get(repo)!;
  const s = await r.signIn(email, password); // lanza RepoError con mensaje claro
  session.set(s);
  await loadAll();
}

export async function logout() {
  stopLive();
  // Último intento de enviar lo pendiente (máximo 4 s). Lo que no salga queda guardado en este equipo.
  if (outbox) await withTimeout(outbox.flush(true), 4000);
  stopOutbox();
  await get(repo)?.signOut();
  session.set(null);
  tenant.set(null);
  productsBase.set([]);
  ordersBase.set([]);
  configBase.set(null);
  categories.set([]);
  collections.set([]);
  iconLibrary.set([]);
  fontLibrary.set([]);
  held.set([]);
  unseenOrders.set(0);
  connection.set('connecting');
  countedOrders.clear();
}

export async function loadAll() {
  const r = get(repo)!;
  const [t, c, p, o, cats, cols, icons, fonts] = await Promise.all([
    r.getTenant(), r.getConfig(), r.listProducts(), r.listOrders(), r.listCategories(), r.listCollections(),
    r.listIcons().catch(() => [] as LibraryIcon[]), // los iconos son un extra: si fallan, el panel abre igual
    r.listFonts().catch(() => [] as import('../types.ts').PlatformFont[]),
  ]);
  iconLibrary.set(icons);
  fontLibrary.set(fonts);
  tenant.set(t);
  configBase.set(c);
  productsBase.set(p);
  ordersBase.set(o);
  categories.set(cats);
  collections.set(cols);
  held.set([]);
  startOutbox(r, t.slug); // recupera lo que quedó pendiente de la vez anterior y lo envía
  startLive(r);
}

// ---------- Cola: arranque, ejecución y errores ----------

async function runAction(r: AdminRepo, a: QueuedAction): Promise<void> {
  switch (a.kind) {
    case 'product.patch': {
      const { id, patch } = a.payload as { id: string; patch: ProductPatch };
      const rows = await r.patchProducts([{ id, patch }]);
      for (const row of rows) productsBase.update((l) => applyChange(l, { type: 'upsert', row }));
      break;
    }
    case 'product.save': {
      const { draft, create, position } = a.payload as SavePayload;
      const row = await r.saveProduct(draft, { create, position });
      productsBase.update((l) => applyChange(l, { type: 'upsert', row }));
      break;
    }
    case 'product.import': {
      const { items } = a.payload as ImportPayload;
      await r.importProducts(items);
      // Se vuelve a leer la lista: así lo importado queda idéntico a lo del servidor y su "eco" en tiempo real no cuenta como novedad.
      productsBase.set(await r.listProducts());
      break;
    }
    case 'product.delete': {
      const { id } = a.payload as { id: string };
      await r.deleteProducts([id]);
      productsBase.update((l) => l.filter((p) => p.id !== id));
      break;
    }
    case 'order.status': {
      const { id, status } = a.payload as { id: string; status: OrderStatus };
      const row = await r.setOrderStatus(id, status);
      ordersBase.update((l) => applyChange(l, { type: 'upsert', row }));
      break;
    }
    case 'config.save': {
      const saved = await r.saveConfig(a.payload as StoreConfig);
      configBase.set(saved);
      break;
    }
    default:
      throw new RepoError(`Cambio desconocido: ${a.kind}`, 'validation');
  }
  pruneHeld(); // el "eco" de lo que acabamos de guardar ya no es una novedad
}

function startOutbox(r: AdminRepo, slug: string) {
  stopOutbox();
  const box = new Outbox({
    run: (a) => runAction(r, a),
    classify: classifyRepoError,
    merge: mergePanel,
    onDrop: (_a, e) => notify(`No se guardó el cambio: ${errText(e)}`, 'error'),
    storage: browserStorage(),
    storageKey: `listo.outbox.panel.${slug}`,
  });
  outbox = box;
  const unsub = box.subscribe((snap) => {
    sync.set(snap);
    // El "overlay" solo se recalcula si cambió el contenido de la cola (no por cada cambio de estado).
    const prev = get(pending);
    const same = prev.length === snap.actions.length && prev.every((p, i) => p.id === snap.actions[i]!.id && p.payload === snap.actions[i]!.payload);
    if (!same) pending.set(snap.actions);
  });
  const detach = attachBrowser(box);
  teardownBrowser = () => { unsub(); detach(); };
}

function stopOutbox() {
  teardownBrowser?.();
  teardownBrowser = null;
  outbox?.dispose();
  outbox = null;
  sync.set({ actions: [], state: 'idle' });
  pending.set([]);
}

/** Espera a que se envíe todo lo pendiente (útil al salir y en las pruebas). */
export async function settled(retryNow = false): Promise<void> {
  await outbox?.flush(retryNow);
}

function act(kind: string, key: string, payload: unknown) {
  if (!outbox) return;
  applyHeld(); // la siguiente acción del usuario es el momento de mezclar las novedades retenidas
  outbox.enqueue({ kind, key, payload });
}

function withTimeout(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    (t as any)?.unref?.();
    p.then(() => { clearTimeout(t); resolve(); }, () => { clearTimeout(t); resolve(); });
  });
}

// ---------- Tiempo real: se RETIENE ----------

function startLive(r: AdminRepo) {
  stopLive();
  unsubscribers = [
    r.onConnection((c) => connection.set(c)),
    r.subscribeProducts((e) => ingest({ t: 'product', e }, HOLD.products)),
    r.subscribeOrders((e) => {
      if (e.type === 'upsert' && !countedOrders.has(e.row.id) && !get(ordersBase).some((o) => o.id === e.row.id)) {
        countedOrders.add(e.row.id);
        unseenOrders.update((n) => n + 1);
        notify('Llegó un pedido nuevo');
      }
      ingest({ t: 'order', e }, HOLD.orders);
    }),
    r.subscribeConfig((c) => ingest({ t: 'config', c }, HOLD.config)),
  ];
}
function stopLive() {
  unsubscribers.forEach((u) => u());
  unsubscribers = [];
}

const baseData = () => ({ products: get(productsBase), orders: get(ordersBase), config: get(configBase) });

function ingest(h: PanelHeld, hold: boolean) {
  if (isRedundant(h, baseData())) return;
  if (hold) held.update((l) => [...l, h]);
  else applyOne(h);
}

function applyOne(h: PanelHeld) {
  if (h.t === 'product') productsBase.update((l) => applyChange(l, h.e));
  else if (h.t === 'order') ordersBase.update((l) => applyChange(l, h.e));
  else configBase.set(h.c);
}

/** Quita de la espera lo que ya está reflejado (por ejemplo el eco de nuestros propios cambios). */
function pruneHeld() {
  const items = get(held);
  if (items.length === 0) return;
  const base = baseData();
  const keep = items.filter((h) => !isRedundant(h, base));
  if (keep.length !== items.length) held.set(keep);
}

/** Mezcla las novedades retenidas con lo que ve la pantalla. Se llama en cada acción del usuario. */
export function applyHeld() {
  const items = get(held);
  if (items.length === 0) return;
  held.set([]);
  for (const h of items) applyOne(h);
}

// ---------- Productos ----------

/** Cambio rápido (en línea o en lote): se ve al instante; se envía en segundo plano. */
export async function patchProducts(updates: { id: string; patch: ProductPatch }[]) {
  for (const { id, patch } of updates) act('product.patch', keyOf.product(id), { id, patch });
}

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

export async function saveProduct(draft: ProductDraft): Promise<AdminProduct | null> {
  if (!outbox) return null;
  applyHeld();
  const list = get(products);
  const existing = draft.id ? list.find((p) => p.id === draft.id) : undefined;
  if (draft.id && !existing) {
    notify('Ese producto ya no existe (¿lo borró otra persona?).', 'error');
    return null;
  }
  const id = draft.id ?? newId();
  const taken = list.filter((p) => p.id !== id).flatMap((p) => [p.slug, ...(p.previousSlugs ?? [])]);
  // El enlace (slug) se decide aquí para que la pantalla ya lo muestre; el servidor lo confirma.
  const slug = existing ? applySlugChange(existing, draft.slug, taken).slug : uniqueSlug(draft.slug || draft.name, taken);
  const payload: SavePayload = {
    draft: { ...deepClone(draft), id, slug },
    create: !existing,
    position: existing ? undefined : Math.max(0, ...list.map((p) => p.position)) + 1,
  };
  outbox.enqueue({ kind: 'product.save', key: keyOf.product(id), payload });
  notify(existing ? 'Producto actualizado' : 'Producto creado');
  return get(products).find((p) => p.id === id) ?? null;
}

/**
 * Importación masiva: los productos se ven al instante y se envían en segundo plano, en lotes.
 * Los ids y los enlaces ya vienen decididos (ver lib/product-import.ts).
 */
export async function importProducts(items: AdminProduct[]): Promise<boolean> {
  if (!outbox || items.length === 0) return false;
  applyHeld();
  outbox.enqueue({ kind: 'product.import', key: `import:${newId()}`, payload: { items } satisfies ImportPayload });
  notify(`Importando ${items.length} producto${items.length === 1 ? '' : 's'}…`);
  return true;
}

export async function deleteProducts(ids: string[]) {
  for (const id of ids) act('product.delete', keyOf.product(id), { id });
  notify(ids.length === 1 ? 'Producto eliminado' : `${ids.length} productos eliminados`);
}

// ---------- Pedidos ----------

export async function setOrderStatus(id: string, status: OrderStatus) {
  const prev = get(orders).find((o) => o.id === id);
  if (!prev || prev.status === status) return;
  act('order.status', keyOf.order(id), { id, status });
}

// ---------- Configuración ----------

/** Guarda solo lo que el rol y el plan permiten (sanitizeConfig) y devuelve lo que quedó. */
export async function saveConfig(next: StoreConfig): Promise<StoreConfig | null> {
  const s = get(session);
  const t = get(tenant);
  const prev = get(config);
  if (!s || !t || !prev) return null;
  const clean = sanitizeConfig(next, prev, s, t.plan);
  if (stableJson(clean) === stableJson(prev)) return prev; // nada que guardar
  act('config.save', keyOf.config(), clean);
  notify('Cambios publicados en tu tienda');
  return clean;
}

export async function refreshCategories() {
  categories.set(await get(repo)!.listCategories());
}

/** Crea o edita una categoría (se guarda al momento, no pasa por la cola). Devuelve null si no se pudo (ya avisó el motivo). */
export async function saveCategory(c: { id?: string; name: string; parentId: string | null }): Promise<Category | null> {
  const problem = validateCategory(c, get(categories));
  if (problem) { notify(problem, 'error'); return null; }
  try {
    const saved = await get(repo)!.saveCategory({ ...(c.id ? get(categories).find((x) => x.id === c.id) : undefined), id: c.id, name: c.name.replace(/\s+/g, ' ').trim(), parentId: c.parentId });
    await refreshCategories();
    notify(c.id ? 'Categoría actualizada' : 'Categoría creada');
    return saved;
  } catch (e) {
    notify(errText(e), 'error');
    return null;
  }
}

export async function deleteCategory(id: string): Promise<boolean> {
  const why = deleteBlockedReason(id, get(categories), productCounts(get(products)));
  if (why) { notify(why, 'error'); return false; }
  try {
    await get(repo)!.deleteCategory(id);
    await refreshCategories();
    notify('Categoría eliminada');
    return true;
  } catch (e) {
    notify(errText(e), 'error');
    return false;
  }
}
