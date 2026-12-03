import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHARE_IMAGE, coverRect, imageFileName } from '../src/lib/image.ts';
import { RATE_STALE_DAYS, parseRate, rateStatus, withRate } from '../src/lib/rate.ts';
import { cleanSeo, getSeoGenerator, imageAlts, pageSuggestion, productSuggestion } from '../src/lib/seo-assistant.ts';
import { buildRobots, buildSitemap, sitemapEntries, xmlEscape } from '../src/lib/sitemap.ts';
import { DESCRIPTION_MAX, TITLE_MAX } from '../src/lib/seo.ts';
import { sanitizeConfig } from '../src/lib/plans.ts';
import { makeUrls } from '../src/lib/urls.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import type { MoneyConfig } from '../src/types.ts';

const NOW = new Date('2026-11-28T12:00:00Z');
const urls = makeUrls('/demo');

// ---------- Nombres de imagen ----------
test('imageFileName: título limpio + número, sin tildes ni símbolos', () => {
  assert.equal(imageFileName('Camiseta Básica Ñandú', 1), 'camiseta-basica-nandu-1.webp');
  assert.equal(imageFileName('  ¡Taza & Vaso! ', 3, 'jpg'), 'taza-vaso-3.jpg');
  assert.equal(imageFileName('', 0), 'foto-1.webp');
  assert.ok(imageFileName('x'.repeat(200), 1).length <= 70);
});

// ---------- Imagen para compartir ----------
test('coverRect: recorte centrado a 1200x630 sin deformar', () => {
  const ratio = SHARE_IMAGE.width / SHARE_IMAGE.height;
  for (const [w, h] of [[4000, 3000], [1000, 1500], [1200, 630], [800, 800], [3000, 500]] as const) {
    const r = coverRect(w, h, SHARE_IMAGE.width, SHARE_IMAGE.height);
    assert.ok(Math.abs(r.sw / r.sh - ratio) < 0.01, `proporción ${w}x${h}`);
    assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.sw <= w && r.sy + r.sh <= h, `dentro de la foto ${w}x${h}`);
  }
  assert.deepEqual(coverRect(1200, 630, 1200, 630), { sx: 0, sy: 0, sw: 1200, sh: 630 });
  assert.deepEqual(coverRect(1000, 1500, 1200, 630), { sx: 0, sy: 488, sw: 1000, sh: 525 }, 'foto vertical: franja central');
  assert.deepEqual(coverRect(0, 10, 1200, 630), { sx: 0, sy: 0, sw: 0, sh: 0 });
  assert.equal(SHARE_IMAGE.maxBytes, 300 * 1024);
});

// ---------- Tasa del día ----------
const money = (secondary?: MoneyConfig['secondary']): MoneyConfig => ({ ...demoStorefront().config.money, secondary });
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

test('rateStatus: apagada, al día, vieja y sin fecha', () => {
  assert.equal(rateStatus(money(undefined), NOW).state, 'off');
  assert.equal(rateStatus(money({ symbol: 'Bs', rate: 0 }), NOW).state, 'off');
  assert.deepEqual(rateStatus(money({ symbol: 'Bs', rate: 40, updatedAt: ago(0) }), NOW), { state: 'ok', days: 0 });
  assert.equal(rateStatus(money({ symbol: 'Bs', rate: 40, updatedAt: ago(RATE_STALE_DAYS) }), NOW).state, 'ok', 'el fin de semana no molesta');
  assert.deepEqual(rateStatus(money({ symbol: 'Bs', rate: 40, updatedAt: ago(5) }), NOW), { state: 'stale', days: 5 });
  assert.equal(rateStatus(money({ symbol: 'Bs', rate: 40 }), NOW).state, 'unknown');
  assert.equal(rateStatus(money({ symbol: 'Bs', rate: 40, updatedAt: 'basura' }), NOW).state, 'unknown');
  assert.equal(rateStatus(money({ symbol: 'Bs', rate: 40, updatedAt: ago(-3) }), NOW).state, 'ok', 'fecha futura no rompe');
});

test('withRate y parseRate', () => {
  const m = withRate(money({ symbol: 'Bs.', rate: 1 }), 45.5, NOW);
  assert.deepEqual(m.secondary, { symbol: 'Bs.', rate: 45.5, updatedAt: NOW.toISOString() });
  assert.equal(withRate(money(undefined), 40, NOW).secondary?.symbol, 'Bs');
  assert.equal(parseRate('45,5'), 45.5);
  assert.equal(parseRate(' 45.123456 '), 45.1235);
  for (const bad of ['', 'abc', '0', '-3', '1e999']) assert.equal(parseRate(bad), null, bad);
});

// ---------- Asistente de SEO (plantilla) ----------
const config = demoStorefront().config;
const camiseta = demoStorefront().products.find((p) => p.id === 'camiseta-basica')!;

test('productSuggestion: título, descripción y alt dentro de los límites, con precio y WhatsApp', () => {
  const r = productSuggestion({ product: camiseta, categoryName: 'Camisetas', config });
  assert.ok(r.title.length <= TITLE_MAX, r.title);
  assert.ok(r.title.includes('Camiseta') && r.title.endsWith(config.name));
  assert.ok(r.description.length <= DESCRIPTION_MAX);
  assert.match(r.description, /\$\d/);
  assert.match(r.description, /WhatsApp/);
  assert.equal(r.alt, `${camiseta.name}, camisetas`);
});

test('productSuggestion: oferta, opciones y agotado', () => {
  const sale = demoStorefront().products.find((p) => p.compareAtPrice && p.compareAtPrice > p.price)!;
  assert.match(productSuggestion({ product: sale, config }).description, /Oferta: .*antes/);
  const withOpts = { ...camiseta, options: [{ name: 'Talla', values: [{ label: 'S' }, { label: 'M' }, { label: 'L' }] }] };
  assert.match(productSuggestion({ product: withOpts, config }).description, /Disponible en talla: S, M, L/);
  const out = { ...camiseta, inStock: false };
  assert.match(productSuggestion({ product: out, config }).description, /Consulta la disponibilidad/);
});

test('productSuggestion: nombre larguísimo o con HTML no rompe los límites', () => {
  const long = { ...camiseta, name: '<b>' + 'Camiseta '.repeat(30) + '</b>', description: '<p>' + 'Texto largo. '.repeat(60) + '</p>' };
  const r = productSuggestion({ product: long, categoryName: 'Ropa', config });
  assert.ok(r.title.length <= TITLE_MAX);
  assert.ok(r.description.length <= DESCRIPTION_MAX);
  assert.ok(!/[<>]/.test(r.title + r.description + r.alt));
});

test('imageAlts: la principal usa el texto base y las demás numeran la vista', () => {
  assert.deepEqual(imageAlts('Taza azul', 3), ['Taza azul', 'Taza azul – vista 2', 'Taza azul – vista 3']);
  assert.deepEqual(imageAlts('Taza', 0), []);
});

test('pageSuggestion: inicio, catálogo y colecciones', () => {
  const base = { config, productCount: 12, names: ['Ropa', 'Hogar', 'Cuidado'] };
  const home = pageSuggestion({ ...base, kind: 'home' });
  const cat = pageSuggestion({ ...base, kind: 'catalog' });
  const col = pageSuggestion({ ...base, kind: 'collections', names: ['Novedades', 'Ofertas'] });
  assert.match(cat.description, /12 productos.*Ropa, Hogar, Cuidado/);
  assert.match(col.description, /Novedades, Ofertas/);
  for (const r of [home, cat, col]) {
    assert.ok(r.title.length <= TITLE_MAX + 10 && r.title.length > 0);
    assert.ok(r.description.length <= DESCRIPTION_MAX);
  }
});

test('getSeoGenerator: hoy es plantilla y responde igual que las funciones puras', async () => {
  const g = getSeoGenerator();
  assert.equal(g.kind, 'template');
  assert.deepEqual(await g.product({ product: camiseta, config }), productSuggestion({ product: camiseta, config }));
});

test('cleanSeo: quita vacíos y devuelve undefined si no queda nada', () => {
  assert.equal(cleanSeo(undefined), undefined);
  assert.equal(cleanSeo({ title: '  ', description: '' }), undefined);
  assert.deepEqual(cleanSeo({ title: ' Hola ', description: '', image: { src: '/a.jpg', alt: 'a' } }), { title: 'Hola', image: { src: '/a.jpg', alt: 'a' } });
});

// ---------- Mapa del sitio y robots ----------
test('sitemap: inicio, catálogo, colecciones, categorías y productos; sin filtros', () => {
  const store = demoStorefront();
  const locs = sitemapEntries(store, urls, 'https://listo.test', NOW).map((e) => e.loc);
  const has = (path: string) => assert.ok(locs.includes(`https://listo.test${path}`), path);
  has('/demo'); has('/demo/catalogo'); has('/demo/colecciones'); has('/demo/colecciones/novedades'); has('/demo/colecciones/ofertas');
  has('/demo/catalogo/ropa'); has(`/demo/producto/${store.products[0]!.slug}`);
  assert.equal(new Set(locs).size, locs.length, 'sin repetidos');
  assert.ok(locs.every((l) => !l.includes('?') && !l.includes('#')));
  assert.equal(locs.filter((l) => l.includes('/producto/')).length, store.products.length);
});

test('sitemap: lo oculto, vacío o fuera de temporada no aparece', () => {
  const store = demoStorefront();
  store.config.home = { news: false, offers: true, collectionIds: [] };
  store.collections.find((c) => c.id === 'regalos')!.endsAt = '2026-11-01';
  const locs = sitemapEntries(store, urls, 'https://listo.test', NOW).map((e) => e.loc);
  assert.ok(!locs.some((l) => l.endsWith('/colecciones/novedades')), 'Novedades oculta');
  assert.ok(!locs.some((l) => l.endsWith('/colecciones/ideas-para-regalar')), 'fuera de temporada');
  assert.ok(!locs.some((l) => l.endsWith('/catalogo/proximamente')), 'categoría sin productos');
});

test('sitemap: sin colecciones no lista /colecciones', () => {
  const store = demoStorefront();
  store.config.home = { news: false, offers: false, collectionIds: [] };
  store.collections = [];
  const locs = sitemapEntries(store, urls, 'https://listo.test', NOW).map((e) => e.loc);
  assert.ok(!locs.includes('https://listo.test/demo/colecciones'));
});

test('buildSitemap: XML bien formado, con fechas AAAA-MM-DD y caracteres escapados', () => {
  const store = demoStorefront();
  store.products[0]!.slug = 'a&b';
  store.products[0]!.createdAt = '2026-11-20T15:00:00.000Z';
  store.products[1]!.createdAt = 'no es fecha';
  const xml = buildSitemap(store, urls, 'https://listo.test', NOW);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<loc>https://listo.test/demo/producto/a%26b</loc>') || xml.includes('a&amp;b'));
  assert.match(xml, /<lastmod>2026-11-20<\/lastmod>/);
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(xml.replace(/<\?xml[^>]*\?>/, '')), 'sin & suelto');
  assert.equal((xml.match(/<url>/g) ?? []).length, (xml.match(/<\/url>/g) ?? []).length);
  assert.equal(xmlEscape(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;');
});

test('buildRobots: bloquea el panel y apunta a cada mapa (ruta) o a uno solo (subdominio)', () => {
  const path = buildRobots('https://listo.test', ['demo', 'otra'], 'path');
  assert.match(path, /Disallow: \/admin/);
  assert.match(path, /Sitemap: https:\/\/listo\.test\/demo\/sitemap\.xml/);
  assert.match(path, /Sitemap: https:\/\/listo\.test\/otra\/sitemap\.xml/);
  const sub = buildRobots('https://tienda.listo.test', ['tienda'], 'subdomain');
  assert.match(sub, /Sitemap: https:\/\/tienda\.listo\.test\/sitemap\.xml/);
  assert.equal((sub.match(/Sitemap:/g) ?? []).length, 1);
});

// ---------- Planes: SEO por página ----------
test('sanitizeConfig: el SEO de páginas lo edita el dueño en cualquier plan, el empleado no', () => {
  const prev = demoStorefront().config;
  const next = structuredClone(prev);
  next.pagesSeo = { catalog: { title: 'Mi catálogo' } };
  next.seo = { ...next.seo, title: 'Mi tienda' };
  for (const plan of ['basic', 'premium'] as const) {
    const out = sanitizeConfig(next, prev, { role: 'owner' }, plan);
    assert.equal(out.pagesSeo?.catalog?.title, 'Mi catálogo');
    assert.equal(out.seo.title, 'Mi tienda');
  }
  const staff = sanitizeConfig(next, prev, { role: 'staff' }, 'premium');
  assert.equal(staff.pagesSeo, prev.pagesSeo);
  assert.equal(staff.seo.title, prev.seo.title);
});
