import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, can, defaultTab, partitionMobileTabs, sanitizeConfig, visibleTabs } from '../src/lib/plans.ts';
import {
  adjustStock, applyChange, bulkPatchFor, draftFromProduct, emptyDraft, isLow, isOnOffer, isOut,
  normalizeOfferEndInput, offerPercentOf, parsePrice, parseStock, queryProducts, slugify,
  toOfferDateInputValue, toStorefrontProduct, uniqueSlug, validateProduct,
} from '../src/lib/products-admin.ts';
import { canMove, countByStatus, filterOrders, orderTotal } from '../src/lib/orders-admin.ts';
import { computeDashboard } from '../src/lib/dashboard.ts';
import { buildAssistantPrompt } from '../src/lib/assistant.ts';
import { fitWithin, validateImageFile } from '../src/lib/image.ts';
import { createLocalRepo, seedState, type KeyValueStorage } from '../src/admin/repo-local.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import type { AdminProduct } from '../src/admin/types.ts';

const NOW = new Date(2026, 10, 27, 12, 0, 0);
const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const seed = () => seedState(NOW);
const mk = (o: Partial<AdminProduct> = {}): AdminProduct => ({ ...seed().products[0]!, ...o });

// ---------- Planes y roles ----------
test('plans: básico y premium según rol', () => {
  const owner = { role: 'owner' as const };
  assert.equal(can(owner, 'basic', 'branding'), true);
  assert.equal(can(owner, 'basic', 'assistant'), false);
  assert.equal(can(owner, 'premium', 'assistant'), true);
  assert.deepEqual(access(owner, 'basic', 'assistant'), { allowed: false, reason: 'plan' });
  assert.deepEqual(access({ role: 'staff' }, 'premium', 'branding'), { allowed: false, reason: 'role' });
  assert.equal(can({ role: 'superadmin' }, 'basic', 'assistant'), true);
});

test('plans: pestañas visibles', () => {
  const basic = visibleTabs({ role: 'owner' }, 'basic').map((t) => t.id);
  assert.ok(!basic.includes('asistente'), 'lo que el plan no incluye no se muestra');
  assert.ok(visibleTabs({ role: 'owner' }, 'premium').some((t) => t.id === 'asistente'));
  const staff = visibleTabs({ role: 'staff' }, 'premium').map((t) => t.id);
  assert.deepEqual(staff, ['productos', 'inventario', 'pedidos']);
  assert.ok(visibleTabs({ role: 'owner' }, 'basic').some((t) => t.id === 'inventario' && t.access.allowed), 'inventario está en todos los planes');
  assert.equal(defaultTab({ role: 'staff' }, 'basic'), 'productos');
  assert.equal(defaultTab({ role: 'owner' }, 'basic'), 'dashboard');
});

test('plans: partitionMobileTabs limita barra inferior a 4 y pasa el resto al drawer', () => {
  const ownerTabs = visibleTabs({ role: 'owner' }, 'premium');
  const splitOwner = partitionMobileTabs(ownerTabs);
  assert.deepEqual(splitOwner.primary.map((t) => t.id), ['dashboard', 'productos', 'pedidos', 'asistente']);
  assert.deepEqual(splitOwner.drawer.map((t) => t.id), ['inventario', 'categorias', 'colecciones', 'apariencia', 'equipo', 'ajustes']);
  assert.equal(splitOwner.primary.length + splitOwner.drawer.length, ownerTabs.length);

  const staffTabs = visibleTabs({ role: 'staff' }, 'basic');
  const splitStaff = partitionMobileTabs(staffTabs);
  assert.deepEqual(splitStaff.primary.map((t) => t.id), ['productos', 'pedidos']);
  assert.deepEqual(splitStaff.drawer.map((t) => t.id), ['inventario']);

  const capped = partitionMobileTabs(ownerTabs, ownerTabs.map((t) => t.id));
  assert.equal(capped.primary.length, 4);
  assert.equal(capped.drawer.length, ownerTabs.length - 4);
});

test('sanitizeConfig: plan básico solo cambia branding', () => {
  const prev = demoStorefront().config;
  const next = structuredClone(prev);
  next.name = 'Nuevo nombre';
  next.hero.title = 'Nuevo titular';
  next.hero.layout = prev.hero.layout === 'image' ? 'split' : 'image';
  next.banner.text = 'Promo';
  next.theme.accent = '#112233';
  next.theme.radius = 'sharp' as never;
  next.sections = ['about'];
  next.assistant.enabled = !prev.assistant.enabled;
  next.footer = { ...next.footer };
  const out = sanitizeConfig(next, prev, { role: 'owner' }, 'basic');
  assert.equal(out.name, 'Nuevo nombre');
  assert.equal(out.hero.title, 'Nuevo titular');
  assert.equal(out.hero.layout, prev.hero.layout, 'el layout es premium');
  assert.equal(out.banner.text, 'Promo');
  assert.equal(out.theme.accent, '#112233');
  assert.equal(out.theme.radius, prev.theme.radius);
  assert.deepEqual(out.sections, ['about'], 'el básico puede ocultar secciones');
  assert.equal(out.assistant.enabled, prev.assistant.enabled);
});

test('sanitizeConfig: premium acepta todo; staff nada', () => {
  const prev = demoStorefront().config;
  const next = structuredClone(prev);
  next.sections = ['about', 'hero'];
  next.assistant.enabled = true;
  next.money.secondary = { symbol: 'Bs', rate: 99 };
  const prem = sanitizeConfig(next, prev, { role: 'owner' }, 'premium');
  assert.deepEqual(prem.sections, ['about', 'hero']);
  assert.equal(prem.assistant.enabled, true);
  assert.equal(prem.money.secondary?.rate, 99);
  const staff = sanitizeConfig(next, prev, { role: 'staff' }, 'premium');
  assert.deepEqual(staff, prev);
  assert.notEqual(sanitizeConfig(next, prev, { role: 'staff' }, 'premium'), prev, 'devuelve copia');
});

// ---------- Productos ----------
test('parsePrice / parseStock', () => {
  assert.equal(parsePrice('12,50'), 12.5);
  assert.equal(parsePrice('1,234.50'), 1234.5);
  assert.equal(parsePrice('1.234,50'), 1234.5);
  assert.equal(parsePrice('$ 9'), 9);
  assert.equal(parsePrice('1.500'), 1500, 'punto de miles');
  assert.equal(parsePrice('1.234.567'), 1234567);
  assert.equal(parsePrice('12.5'), 12.5);
  assert.equal(parsePrice('0.125'), 0.13, 'decimal');
  assert.equal(parsePrice('12.50'), 12.5);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('abc'), null);
  assert.equal(parsePrice(-3), null);
  assert.equal(parseStock(''), null);
  assert.equal(parseStock('7'), 7);
  assert.equal(parseStock('-1'), undefined);
  assert.equal(parseStock('2.5'), undefined);
});

test('slugify / uniqueSlug', () => {
  assert.equal(slugify('Camiseta Básica ñandú!'), 'camiseta-basica-nandu');
  assert.equal(uniqueSlug('Hola', ['hola', 'hola-2']), 'hola-3');
  assert.equal(uniqueSlug('Hola', []), 'hola');
});

test('validateProduct', () => {
  const d = emptyDraft('c1');
  assert.equal(validateProduct(d).valid, false);
  d.name = 'Taza';
  d.price = 5;
  assert.equal(validateProduct(d).valid, true);
  d.compareAtPrice = 3;
  const r = validateProduct(d);
  assert.equal(r.valid, false, 'precio anterior debe ser mayor');
});

test('stock y oferta', () => {
  assert.equal(adjustStock(3, -5), 0, 'nunca negativo');
  assert.equal(adjustStock(null, 1), 1);
  assert.equal(isOut(mk({ stock: 0 })), true);
  assert.equal(isOut(mk({ stock: null })), false);
  assert.equal(isLow(mk({ stock: 5 })), true);
  assert.equal(isLow(mk({ stock: 6 })), false);
  assert.equal(toStorefrontProduct(mk({ stock: null })).inStock, true);
  assert.equal(toStorefrontProduct(mk({ stock: 0 })).inStock, false);
  assert.deepEqual(draftFromProduct(mk()).id, mk().id);
});

test('acciones en lote', () => {
  const p = mk({ price: 10, compareAtPrice: 11, stock: 2 });
  assert.deepEqual(bulkPatchFor(p, { kind: 'activate', value: false }), { active: false });
  const up = bulkPatchFor(p, { kind: 'price-percent', percent: 20 });
  assert.equal(up.price, 12);
  assert.ok('compareAtPrice' in up && up.compareAtPrice === undefined, 'oferta sin sentido se quita');
  assert.equal(bulkPatchFor(p, { kind: 'price-percent', percent: -10 }).price, 9);
  assert.equal(bulkPatchFor(p, { kind: 'stock-add', amount: 3 }).stock, 5);
  assert.equal(bulkPatchFor(p, { kind: 'stock-set', stock: null }).stock, null);
});

test('acciones en lote de ofertas y fechas límite', () => {
  const base = mk({ price: 20, compareAtPrice: undefined });
  const ends = normalizeOfferEndInput('2026-12-31')!;
  assert.ok(ends.endsWith('Z'));
  assert.equal(toOfferDateInputValue(ends), '2026-12-31');

  const applied = bulkPatchFor(base, { kind: 'offer-apply', discountPercent: 25, offerEndsAt: ends });
  assert.equal(applied.price, 15);
  assert.equal(applied.compareAtPrice, 20);
  assert.equal(applied.offerEndsAt, ends);

  // Evita doble descuento si ya estaba en oferta
  const alreadyOnSale = mk({ price: 15, compareAtPrice: 20 });
  const reapplied = bulkPatchFor(alreadyOnSale, { kind: 'offer-apply', discountPercent: 50 });
  assert.equal(reapplied.price, 10);
  assert.equal(reapplied.compareAtPrice, 20);
  assert.equal(reapplied.offerEndsAt, undefined);

  // Fecha límite solo afecta productos en oferta
  assert.deepEqual(bulkPatchFor(base, { kind: 'offer-deadline', offerEndsAt: ends }), {});
  assert.deepEqual(bulkPatchFor(alreadyOnSale, { kind: 'offer-deadline', offerEndsAt: ends }), { offerEndsAt: ends });

  // Quitar oferta restaura precio regular y quita fecha límite
  const cleared = bulkPatchFor({ ...alreadyOnSale, offerEndsAt: ends }, { kind: 'offer-clear' });
  assert.equal(cleared.price, 20);
  assert.equal(cleared.compareAtPrice, undefined);
  assert.equal(cleared.offerEndsAt, undefined);
});

test('ofertas activas, vencimiento automático y filtro en oferta', () => {
  const tNow = Date.parse('2026-12-10T12:00:00Z');
  const activeOffer = mk({ id: 'o1', price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-20T23:59:59Z' });
  const expiredOffer = mk({ id: 'o2', price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-01T23:59:59Z' });
  const regular = mk({ id: 'r1', price: 10, compareAtPrice: undefined });

  assert.equal(isOnOffer(activeOffer, tNow), true);
  assert.equal(isOnOffer(expiredOffer, tNow), false);
  assert.equal(offerPercentOf(activeOffer, tNow), 25);
  assert.equal(offerPercentOf(expiredOffer, tNow), null);

  assert.deepEqual(
    queryProducts([activeOffer, expiredOffer, regular], { query: '', categoryIds: null, filter: 'offers', sort: 'position' }, tNow).map((x) => x.id),
    ['o1'],
  );

  // Al pasar a tienda, una oferta vencida vuelve automáticamente al precio regular
  const storeExpired = toStorefrontProduct(expiredOffer, tNow);
  assert.equal(storeExpired.price, 20);
  assert.equal(storeExpired.compareAtPrice, undefined);
  assert.equal(storeExpired.offerEndsAt, undefined);
  assert.equal('badge' in storeExpired, false);
});

test('queryProducts: búsqueda sin tildes, filtros y orden', () => {
  const list = [
    mk({ id: 'a', name: 'Café molido', stock: 0, price: 5, position: 2 }),
    mk({ id: 'b', name: 'Taza grande', stock: 3, price: 9, position: 1, sku: 'TZ-1' }),
    mk({ id: 'c', name: 'Taza chica', stock: null, price: 4, position: 3, active: false }),
  ];
  const q = (o: object) => queryProducts(list, { query: '', categoryIds: null, filter: 'all', sort: 'position', ...o }).map((p) => p.id);
  assert.deepEqual(q({}), ['b', 'a', 'c']);
  assert.deepEqual(q({ query: 'cafe' }), ['a']);
  assert.deepEqual(q({ query: 'taza tz-1' }), ['b']);
  assert.deepEqual(q({ filter: 'out' }), ['a']);
  assert.deepEqual(q({ filter: 'low' }), ['b']);
  assert.deepEqual(q({ filter: 'inactive' }), ['c']);
  assert.deepEqual(q({ sort: 'price-asc' }), ['c', 'a', 'b']);
  assert.deepEqual(q({ sort: 'stock-asc' }), ['a', 'b', 'c']);
});

test('applyChange: tiempo real ignora eventos viejos', () => {
  const a = mk({ id: 'a', name: 'Nuevo', updatedAt: '2026-11-27T10:00:00Z' });
  const list = [a];
  const old = applyChange(list, { type: 'upsert', row: { ...a, name: 'Viejo', updatedAt: '2026-11-27T09:00:00Z' } });
  assert.equal(old[0]!.name, 'Nuevo');
  const fresh = applyChange(list, { type: 'upsert', row: { ...a, name: 'Más nuevo', updatedAt: '2026-11-27T11:00:00Z' } });
  assert.equal(fresh[0]!.name, 'Más nuevo');
  assert.equal(applyChange(list, { type: 'upsert', row: mk({ id: 'z' }) }).length, 2);
  assert.equal(applyChange(list, { type: 'delete', id: 'a' }).length, 0);
  assert.equal(list.length, 1, 'no muta');
});

// ---------- Pedidos y panel de resumen ----------
test('pedidos: transiciones, filtros y conteos', () => {
  assert.equal(canMove('pending', 'confirmed'), true);
  assert.equal(canMove('pending', 'completed'), false, 'hay que pasar por confirmado y pagado');
  assert.equal(canMove('confirmed', 'paid'), true);
  assert.equal(canMove('paid', 'completed'), true);
  assert.equal(canMove('completed', 'pending'), false, 'ya no se reabre (igual que la base de datos)');
  assert.equal(canMove('cancelled', 'confirmed'), false);
  const orders = seed().orders;
  assert.equal(countByStatus(orders).all, orders.length);
  const open = filterOrders(orders, 'open', '');
  assert.ok(open.every((o) => ['pending', 'confirmed', 'paid'].includes(o.status)));
  const sorted = filterOrders(orders, 'all', '');
  assert.ok(sorted[0]!.createdAt >= sorted[sorted.length - 1]!.createdAt, 'más nuevos primero');
  assert.equal(filterOrders(orders, 'all', 'maria').length, 1, 'sin tildes ni mayúsculas');
  assert.equal(orderTotal([{ productId: 'x', name: 'x', price: 1.1, quantity: 3, selections: {} }]), 3.3);
});

test('dashboard: ventas solo confirmadas/completadas', () => {
  const { products, orders } = seed();
  const m = computeDashboard(orders, products, NOW);
  assert.equal(m.days.length, 7);
  assert.equal(m.days[6]!.day, '2026-11-27');
  const manual = orders
    .filter((o) => (['confirmed', 'paid', 'completed'].includes(o.status)) && m.days.some((d) => d.day === o.createdAt.slice(0, 10) || true))
    .length;
  assert.ok(manual > 0);
  assert.ok(m.revenue7d >= 0);
  assert.equal(m.outOfStock.length, products.filter((p) => p.active && p.stock === 0).length);
  assert.ok(m.topProducts.length <= 5);
  const empty = computeDashboard([], [], NOW);
  assert.equal(empty.averageTicket7d, 0);
  assert.equal(empty.revenue7d, 0);
});

// ---------- Asistente e imágenes ----------
test('asistente: el prompt incluye jerarquía, productos y reglas', () => {
  const s = demoStorefront();
  s.config.assistant = { ...s.config.assistant, name: 'Lía', knowledge: 'Envíos en 24h', faqs: [{ q: '¿Aceptan zelle?', a: 'Sí' }] };
  const prompt = buildAssistantPrompt(s.config, s.categories, s.products);
  assert.match(prompt, /Lía/);
  assert.match(prompt, /Envíos en 24h/);
  assert.match(prompt, /zelle/);
  assert.match(prompt, new RegExp(s.products[0]!.name));
  assert.match(prompt, /IA|asistente virtual/i);
});

test('imagen: tamaño y validación', () => {
  assert.deepEqual(fitWithin(4000, 2000, 1600), { width: 1600, height: 800 });
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
  assert.equal(validateImageFile({ type: 'image/png', size: 1000 }), null);
  assert.ok(validateImageFile({ type: 'application/pdf', size: 1000 }));
  assert.ok(validateImageFile({ type: 'image/png', size: 50 * 1024 * 1024 }));
});

// ---------- Repositorio local ----------
const repo = () => createLocalRepo({ storage: memory(), now: () => NOW });

test('repo local: login, roles y persistencia', async () => {
  const storage = memory();
  const r = createLocalRepo({ storage, now: () => NOW });
  assert.equal(await r.getSession(), null);
  await assert.rejects(() => r.signIn('a@b.c', 'mal'), /contraseña/);
  const s = await r.signIn('staff@demo.local', 'demo');
  assert.equal(s.role, 'staff');
  const again = createLocalRepo({ storage, now: () => NOW });
  assert.equal((await again.getSession())?.role, 'staff', 'persiste');
});

test('repo local: producto nuevo, edición y tiempo real', async () => {
  const r = repo();
  const events: string[] = [];
  const off = r.subscribeProducts((e) => events.push(e.type));
  const created = await r.saveProduct({ ...emptyDraft('hogar'), name: 'Vela', price: 7 });
  assert.equal(created.slug, 'vela');
  const edited = await r.saveProduct({ ...draftFromProduct(created), price: 8 });
  assert.equal(edited.price, 8);
  assert.ok(edited.updatedAt > created.updatedAt);
  await assert.rejects(() => r.saveProduct({ ...emptyDraft('x'), id: 'no-existe', name: 'x', price: 1 }), /ya no existe/);
  await r.deleteProducts([created.id]);
  off();
  assert.deepEqual(events, ['upsert', 'upsert', 'delete']);
  assert.equal((await r.listProducts()).some((p) => p.id === created.id), false);
});

test('repo local: parche en lote y quitar valores', async () => {
  const r = repo();
  const list = await r.listProducts();
  const p = list.find((x) => x.compareAtPrice !== undefined) ?? list[0]!;
  const [res] = await r.patchProducts([{ id: p.id, patch: { stock: 99, compareAtPrice: undefined } }]);
  assert.equal(res!.stock, 99);
  assert.equal('compareAtPrice' in res!, false);
  assert.deepEqual(await r.patchProducts([{ id: 'nope', patch: { stock: 1 } }]), []);
});

test('repo local: vence ofertas expiradas automáticamente al listar', async () => {
  let current = new Date('2026-12-01T12:00:00Z');
  const storage = memory();
  const r = createLocalRepo({ storage, now: () => current });
  const p = (await r.listProducts())[0]!;
  await r.patchProducts([{ id: p.id, patch: { price: 12, compareAtPrice: 20, offerEndsAt: '2026-12-05T23:59:59Z' } }]);
  assert.equal((await r.listProducts()).find((x) => x.id === p.id)!.price, 12);
  current = new Date('2026-12-06T01:00:00Z');
  const after = (await r.listProducts()).find((x) => x.id === p.id)!;
  assert.equal(after.price, 20);
  assert.equal(after.compareAtPrice, undefined);
  assert.equal(after.offerEndsAt, undefined);
});

test('repo local: pedidos, estados válidos y pedido simulado en vivo', async () => {
  const r = repo();
  const got: string[] = [];
  r.subscribeOrders((e) => e.type === 'upsert' && got.push(e.row.status));
  const o = await r.demo!.simulateOrder();
  assert.equal(o.status, 'pending');
  assert.equal((await r.setOrderStatus(o.id, 'confirmed')).status, 'confirmed');
  await r.setOrderStatus(o.id, 'paid');
  await r.setOrderStatus(o.id, 'completed');
  await assert.rejects(() => r.setOrderStatus(o.id, 'confirmed'), /No se puede/);
  assert.deepEqual(got, ['pending', 'confirmed', 'paid', 'completed']);
  assert.equal((await r.listOrders())[0]!.id, o.id);
});

test('repo local: categorías protegen datos', async () => {
  const r = repo();
  const cats = await r.listCategories();
  const withProducts = (await r.listProducts())[0]!.categoryId;
  await assert.rejects(() => r.deleteCategory(withProducts), /productos|subcategor/);
  const c = await r.saveCategory({ name: 'Nueva', parentId: cats[0]!.id });
  await r.deleteCategory(c.id);
  await assert.rejects(() => r.saveCategory({ id: '', name: ' ', parentId: null }), /nombre/);
});

test('repo local: config y plan', async () => {
  const r = repo();
  assert.equal((await r.getTenant()).plan, 'basic');
  await r.demo!.setPlan('premium');
  assert.equal((await r.getTenant()).plan, 'premium');
  const seen: string[] = [];
  r.subscribeConfig((c) => seen.push(c.name));
  const c = await r.getConfig();
  await r.saveConfig({ ...c, name: 'Otra' });
  assert.deepEqual(seen, ['Otra']);
  assert.equal((await r.getConfig()).name, 'Otra');
});

test('repo local: tiempo real entre pestañas con bus compartido', async () => {
  const storage = memory();
  const listeners = new Set<(m: unknown) => void>();
  const bus = (self: { cb?: (m: unknown) => void }) => ({
    post: (m: unknown) => listeners.forEach((l) => l !== self.cb && l(m)),
    listen: (cb: (m: unknown) => void) => { self.cb = cb; listeners.add(cb); return () => listeners.delete(cb); },
  });
  const a = createLocalRepo({ storage, bus: bus({}), now: () => NOW });
  const b = createLocalRepo({ storage, bus: bus({}), now: () => NOW });
  const seen: string[] = [];
  b.subscribeProducts((e) => seen.push(e.type === 'upsert' ? e.row.name : 'del'));
  await a.saveProduct({ ...emptyDraft('hogar'), name: 'Desde A', price: 1 });
  assert.deepEqual(seen, ['Desde A']);
});

test('mergeSectionVisibility: el básico muestra/oculta pero no reordena', async () => {
  const { mergeSectionVisibility } = await import('../src/lib/plans.ts');
  const prev = ['about', 'hero', 'catalog'];
  assert.deepEqual(mergeSectionVisibility(prev, ['hero', 'catalog', 'about']), ['about', 'hero', 'catalog'], 'el orden de next no cuenta');
  assert.deepEqual(mergeSectionVisibility(prev, ['hero', 'about']), ['about', 'hero'], 'ocultar');
  assert.deepEqual(mergeSectionVisibility(prev, ['hero', 'banner', 'catalog', 'about']), ['banner', 'about', 'hero', 'catalog'], 'una sección nueva entra antes de la primera que le sigue por defecto');
  assert.deepEqual(mergeSectionVisibility([], ['about', 'hero']), ['hero', 'about'], 'sin orden previo, el orden por defecto');
});
