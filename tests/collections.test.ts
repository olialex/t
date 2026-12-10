import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOME_MAX_SHELVES, NEWS_LIMIT, collectionSections, findCollection, homeShelves, isActiveNow, newProducts,
  resolveCollections, seasonLabel,
} from '../src/lib/collections.ts';
import { categoryPage, categorySlug, buildCategoryTree } from '../src/lib/filters.ts';
import { itemListJsonLd } from '../src/lib/seo.ts';
import { CARD_STYLES, cardStyleOf } from '../src/lib/theme.ts';
import { sanitizeConfig } from '../src/lib/plans.ts';
import { makeUrls } from '../src/lib/urls.ts';
import { createLocalRepo, seedState, type KeyValueStorage } from '../src/admin/repo-local.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import type { Collection, Product } from '../src/types.ts';

const NOW = new Date('2026-11-28T12:00:00');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const mkStore = () => {
  const s = demoStorefront();
  // Fechas fijas respecto a NOW (el demo usa la fecha real)
  const dates: Record<string, number> = { 'vela-soja': 5, 'crema-manos': 3, 'manta-tejida': 12, 'sudadera-capucha': 20, 'bolso-tela': 50, 'camiseta-basica': 90 };
  for (const p of s.products) p.createdAt = p.id in dates ? ago(dates[p.id]!) : ago(200);
  return s;
};
const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

// ---------- Novedades y Ofertas (automáticas) ----------
test('newProducts: solo los de los últimos N días (30 por defecto), el más reciente primero', () => {
  const s = mkStore();
  assert.deepEqual(newProducts(s.products, NOW).map((p) => p.id), ['crema-manos', 'vela-soja', 'manta-tejida', 'sudadera-capucha']);
  assert.deepEqual(newProducts(s.products, NOW, 10).map((p) => p.id), ['crema-manos', 'vela-soja']);
});

test('newProducts: sin fecha solo cuenta la etiqueta «Nuevo»; respeta el límite', () => {
  const base = mkStore().products[0]!;
  const mk = (id: string, extra: Partial<Product>): Product => ({ ...base, id, createdAt: undefined, badge: undefined, ...extra });
  const list = [mk('a', { badge: 'Nuevo' }), mk('b', { badge: 'nueva' }), mk('c', {}), mk('d', { badge: 'Oferta' })];
  assert.deepEqual(newProducts(list, NOW).map((p) => p.id), ['a', 'b']);
  const many = Array.from({ length: 30 }, (_, i) => mk(`p${i}`, { createdAt: ago(i % 10) }));
  assert.equal(newProducts(many, NOW).length, NEWS_LIMIT);
});

test('resolveCollections: Novedades y Ofertas existen por defecto, antes que las manuales', () => {
  const s = mkStore();
  const all = resolveCollections(s, NOW);
  assert.deepEqual(all.slice(0, 2).map((c) => c.slug), ['novedades', 'ofertas']);
  assert.equal(all[0]!.kind, 'auto');
  assert.deepEqual(all[1]!.items.map((p) => p.id).sort(), ['gorra-lisa', 'jabon-artesanal', 'taza-ceramica']);
  assert.ok(all.some((c) => c.kind === 'manual'));
});

test('resolveCollections: oculta = no existe (ni en el listado ni por URL)', () => {
  const s = mkStore();
  s.config.home = { news: false, offers: true, collectionIds: [] };
  const all = resolveCollections(s, NOW);
  assert.equal(findCollection(all, 'novedades'), undefined);
  assert.ok(findCollection(all, 'ofertas'));
});

test('resolveCollections: una automática vacía se oculta sola', () => {
  const s = mkStore();
  s.products = s.products.map((p) => ({ ...p, compareAtPrice: undefined }));
  assert.equal(findCollection(resolveCollections(s, NOW), 'ofertas'), undefined);
});

test('resolveCollections: una manual con el mismo texto de URL gana a la automática', () => {
  const s = mkStore();
  s.collections.push({ id: 'mis-ofertas', slug: 'ofertas', title: 'Mis ofertas', productIds: ['vela-soja'] });
  const hit = findCollection(resolveCollections(s, NOW), 'ofertas')!;
  assert.equal(hit.kind, 'manual');
  assert.equal(hit.title, 'Mis ofertas');
});

test('resolveCollections: manuales vacías o sin productos reales no existen', () => {
  const s = mkStore();
  s.collections.push({ id: 'vacia', slug: 'vacia', title: 'Vacía', productIds: [] }, { id: 'fantasma', slug: 'fantasma', title: 'F', productIds: ['no-existe'] });
  const all = resolveCollections(s, NOW);
  assert.equal(findCollection(all, 'vacia'), undefined);
  assert.equal(findCollection(all, 'fantasma'), undefined);
});

// ---------- Temporadas ----------
test('isActiveNow: fechas opcionales, el día final cuenta completo', () => {
  const c = (startsAt?: string, endsAt?: string) => ({ startsAt, endsAt });
  assert.equal(isActiveNow(c(), NOW), true);
  assert.equal(isActiveNow(c('2026-12-01'), NOW), false, 'aún no empieza');
  assert.equal(isActiveNow(c('2026-11-01', '2026-11-28'), NOW), true, 'termina hoy: sigue activa');
  assert.equal(isActiveNow(c(undefined, '2026-11-27'), NOW), false, 'ya terminó');
  assert.equal(isActiveNow(c('texto raro', 'otro'), NOW), true, 'fechas inválidas se ignoran');
});

test('resolveCollections: una colección fuera de temporada desaparece', () => {
  const s = mkStore();
  s.collections.find((c) => c.id === 'regalos')!.endsAt = '2026-11-01';
  assert.equal(findCollection(resolveCollections(s, NOW), 'ideas-para-regalar'), undefined);
  s.collections.find((c) => c.id === 'regalos')!.endsAt = '2026-12-25';
  assert.ok(findCollection(resolveCollections(s, NOW), 'ideas-para-regalar'));
});

test('seasonLabel', () => {
  assert.equal(seasonLabel({}), '');
  assert.match(seasonLabel({ endsAt: '2026-12-31' }), /^Hasta el 31 dic/);
  assert.match(seasonLabel({ startsAt: '2026-12-01' }), /^Desde el 1 dic/);
  assert.match(seasonLabel({ startsAt: '2026-12-01', endsAt: '2026-12-31' }), /1 dic.+31 dic/);
});

// ---------- Inicio ----------
test('homeShelves: por defecto solo Novedades y Ofertas', () => {
  const s = mkStore();
  const shelves = homeShelves(resolveCollections(s, NOW), s.config.home);
  assert.deepEqual(shelves.map((c) => c.slug), ['novedades', 'ofertas']);
});

test('homeShelves: suma las elegidas en su orden, ignora ids que no existen y respeta el máximo', () => {
  const s = mkStore();
  s.config.home = { news: true, offers: true, collectionIds: ['regalos', 'fantasma', 'basicos', 'regalos'] };
  const all = resolveCollections(s, NOW);
  const shelves = homeShelves(all, s.config.home);
  assert.deepEqual(shelves.map((c) => c.id), ['auto:news', 'auto:offers', 'regalos', 'basicos'], 'sin repetidos');
  assert.equal(homeShelves(all, s.config.home, 3).length, 3);
  assert.equal(HOME_MAX_SHELVES, 4);
});

test('homeShelves: sin Novedades ni Ofertas y sin elegidas, el inicio no tiene colecciones', () => {
  const s = mkStore();
  s.config.home = { news: false, offers: false, collectionIds: [] };
  assert.deepEqual(homeShelves(resolveCollections(s, NOW), s.config.home), []);
});

// ---------- Página de colecciones por secciones ----------
test('collectionSections: Destacadas, De temporada y Todas; cada colección sale una sola vez', () => {
  const s = mkStore();
  s.collections.find((c) => c.id === 'regalos')!.endsAt = '2026-12-25';
  s.config.home = { news: true, offers: true, collectionIds: ['basicos'] };
  const sections = collectionSections(resolveCollections(s, NOW), s.config.home);
  assert.deepEqual(sections.map((x) => x.id), ['featured', 'seasonal', 'all']);
  assert.deepEqual(sections[0]!.collections.map((c) => c.id), ['auto:news', 'auto:offers', 'basicos']);
  assert.deepEqual(sections[1]!.collections.map((c) => c.id), ['regalos']);
  assert.deepEqual(sections[2]!.collections.map((c) => c.id), ['ofertas']);
  const ids = sections.flatMap((x) => x.collections.map((c) => c.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('collectionSections: sin colecciones no hay secciones', () => {
  const s = mkStore();
  s.config.home = { news: false, offers: false, collectionIds: [] };
  s.collections = [] as Collection[];
  assert.deepEqual(collectionSections(resolveCollections(s, NOW), s.config.home), []);
});

// ---------- Categorías (páginas propias) ----------
test('categoryPage: incluye subcategorías y sus productos', () => {
  const s = mkStore();
  const page = categoryPage(s.categories, s.products, 'ropa')!;
  assert.equal(page.category.name, 'Ropa');
  assert.ok(page.items.every((p) => ['ropa-camisetas', 'ropa-abrigo', 'ropa-accesorios'].includes(p.categoryId)));
  assert.deepEqual(page.children.map((c) => c.slug).sort(), ['ropa-abrigo', 'ropa-accesorios', 'ropa-camisetas']);
});

test('categoryPage: usa el slug si existe, y una categoría vacía o desconocida da null (404)', () => {
  const s = mkStore();
  s.categories.find((c) => c.id === 'hogar')!.slug = 'casa';
  assert.equal(categorySlug(s.categories.find((c) => c.id === 'hogar')!), 'casa');
  assert.ok(categoryPage(s.categories, s.products, 'casa'));
  assert.equal(categoryPage(s.categories, s.products, 'hogar'), null, 'el id ya no es la dirección');
  assert.equal(categoryPage(s.categories, s.products, 'proximamente'), null, 'sin productos');
  assert.equal(categoryPage(s.categories, s.products, 'no-existe'), null);
  assert.equal(categoryPage(s.categories, s.products, undefined), null);
});

test('buildCategoryTree: cada nodo trae su slug', () => {
  const s = mkStore();
  const node = buildCategoryTree(s.categories, s.products).find((n) => n.id === 'ropa')!;
  assert.equal(node.slug, 'ropa');
});

test('itemListJsonLd: URLs absolutas, posición y límite', () => {
  const s = mkStore();
  const urls = makeUrls('/demo');
  const ld = itemListJsonLd(s.products, urls, 'https://listo.test', 3) as { itemListElement: { position: number; url: string }[] };
  assert.equal(ld.itemListElement.length, 3);
  assert.equal(ld.itemListElement[0]!.position, 1);
  assert.match(ld.itemListElement[0]!.url, /^https:\/\/listo\.test\/demo\/producto\//);
});

// ---------- Estilos de card ----------
test('cardStyleOf: 2 estilos; valores viejos («overlay») o raros caen en «classic»', () => {
  assert.deepEqual(CARD_STYLES.map((c) => c.id), ['classic', 'boxed']);
  assert.equal(cardStyleOf({ cardStyle: 'boxed' }), 'boxed');
  assert.equal(cardStyleOf({ cardStyle: 'overlay' as never }), 'classic');
  assert.equal(cardStyleOf({}), 'classic');
  assert.equal(cardStyleOf({ cardStyle: 'otro' as never }), 'classic');
});

// ---------- Planes ----------
test('sanitizeConfig: básico puede ocultar Novedades/Ofertas pero no elegir colecciones ni cambiar el diseño de cards', () => {
  const prev = demoStorefront().config;
  const next = structuredClone(prev);
  next.home = { news: false, offers: true, collectionIds: ['regalos'] };
  next.theme.cardStyle = 'boxed';
  const out = sanitizeConfig(next, prev, { role: 'owner' }, 'basic');
  assert.equal(out.home.news, false);
  assert.equal(out.home.offers, true);
  assert.deepEqual(out.home.collectionIds, [], 'elegir colecciones es premium');
  assert.equal(out.theme.cardStyle, 'classic', 'el diseño de cards es premium');
});

test('sanitizeConfig: premium elige colecciones y diseño de cards; staff nada', () => {
  const prev = demoStorefront().config;
  const next = structuredClone(prev);
  next.home = { news: true, offers: false, collectionIds: ['regalos', 'basicos'] };
  next.theme.cardStyle = 'boxed';
  const prem = sanitizeConfig(next, prev, { role: 'owner' }, 'premium');
  assert.deepEqual(prem.home, next.home);
  assert.equal(prem.theme.cardStyle, 'boxed');
  assert.deepEqual(sanitizeConfig(next, prev, { role: 'staff' }, 'premium').home, prev.home);
});

// ---------- Panel (repo local) ----------
test('repo-local: lista las colecciones y los productos nuevos reciben fecha de creación', async () => {
  const repo = createLocalRepo({ storage: memory(), now: () => NOW });
  await repo.signIn('owner@demo.test', 'demo');
  const cols = await repo.listCollections();
  assert.ok(cols.length >= 3);
  const saved = await repo.saveProduct({
    name: 'Producto nuevo', price: 5, categoryId: 'cuidado', stock: 3, active: true, images: [], options: [], specs: [],
  });
  assert.ok(saved.createdAt && new Date(saved.createdAt).getTime() >= NOW.getTime());
});

test('repo-local: datos guardados antes de esta versión se completan (home, colecciones, estilo de card)', async () => {
  const old = seedState(NOW) as unknown as Record<string, any>;
  delete old.collections;
  delete old.config.home;
  delete old.config.theme.cardStyle;
  delete old.config.merchandising;
  const storage = memory();
  storage.setItem('listo_admin_demo_v1', JSON.stringify(old));
  const repo = createLocalRepo({ storage, now: () => NOW });
  const cfg = await repo.getConfig();
  assert.deepEqual(cfg.home, { news: true, offers: true, collectionIds: [] });
  assert.equal(cfg.theme.cardStyle, 'classic');
  assert.equal(cfg.merchandising?.defaultStrategy, 'balanced');
  assert.ok((await repo.listCollections()).length > 0);
});
