import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidTenantSlug, makeUrls, storeBase } from '../src/lib/urls.ts';
import {
  absoluteUrl, autoProductDescription, breadcrumbJsonLd, categoryTrail, DESCRIPTION_MAX, findProductBySlug, localeFor,
  pageSeo, productSeo, relatedProducts, safeJson, siteJsonLd, titleWith, truncate, TITLE_MAX,
} from '../src/lib/seo.ts';
import { applySlugChange, draftFromProduct, toStorefrontProduct } from '../src/lib/products-admin.ts';
import { createLocalRepo, seedState } from '../src/admin/repo-local.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';

const store = demoStorefront();
const urls = makeUrls('/demo');
const ORIGIN = 'https://tienda.com';
const prod = (id: string) => store.products.find((p) => p.id === id)!;

// ---------- URLs ----------
test('urls: modo path arma enlaces con el prefijo del cliente', () => {
  assert.equal(storeBase('demo', 'path'), '/demo');
  assert.equal(urls.home(), '/demo');
  assert.equal(urls.collections(), '/demo/colecciones');
  assert.equal(urls.collection('ofertas-de-temporada'), '/demo/colecciones/ofertas-de-temporada');
  assert.equal(urls.product('taza'), '/demo/producto/taza');
  assert.equal(urls.catalog(), '/demo/catalogo');
  assert.equal(urls.catalog({ categoria: 'ropa', q: '', orden: undefined }), '/demo/catalogo?categoria=ropa');
  assert.equal(urls.category('ropa-camisetas'), '/demo/catalogo/ropa-camisetas');
});

test('urls: modo subdominio no lleva prefijo (cambio de modo sin tocar componentes)', () => {
  const sub = makeUrls(storeBase('demo', 'subdomain'));
  assert.equal(sub.home(), '/');
  assert.equal(sub.product('taza'), '/producto/taza');
  assert.equal(sub.resolve('/colecciones'), '/colecciones');
  assert.equal(sub.resolve('#nosotros'), '#nosotros');
});

test('urls: resolve convierte los enlaces guardados en la configuración', () => {
  assert.equal(urls.resolve('/'), '/demo');
  assert.equal(urls.resolve('/#catalogo'), '/demo#catalogo');
  assert.equal(urls.resolve('/colecciones'), '/demo/colecciones');
  assert.equal(urls.resolve('#nosotros'), '/demo#nosotros');
  assert.equal(urls.resolve('/?categoria=offers#catalogo'), '/demo?categoria=offers#catalogo');
  assert.equal(urls.resolve('https://instagram.com/x'), 'https://instagram.com/x');
  assert.equal(urls.resolve('mailto:a@b.c'), 'mailto:a@b.c');
  assert.equal(urls.resolve(''), '/demo');
});

test('urls: strip y absolute', () => {
  assert.equal(urls.strip('/demo'), '/');
  assert.equal(urls.strip('/demo/colecciones/x'), '/colecciones/x');
  assert.equal(urls.strip('/otro/colecciones'), '/otro/colecciones');
  assert.equal(urls.absolute('/demo/producto/a', 'https://x.com/'), 'https://x.com/demo/producto/a');
  assert.equal(urls.absolute('https://cdn.com/a.jpg', 'https://x.com'), 'https://cdn.com/a.jpg');
});

test('urls: nombres de comercio válidos y reservados', () => {
  assert.equal(isValidTenantSlug('mi-tienda'), true);
  for (const bad of ['admin', 'api', 'colecciones', 'producto', 'A', 'a.b', '-x', 'x-', '', undefined, 'demo-assets']) {
    assert.equal(isValidTenantSlug(bad), false, String(bad));
  }
});

// ---------- Textos SEO ----------
test('seo: truncate no parte palabras y titleWith respeta 60 caracteres', () => {
  assert.equal(truncate('hola mundo', 20), 'hola mundo');
  const t = truncate('una frase bastante larga que no cabe en el espacio disponible', 30);
  assert.ok(t.length <= 30 && t.endsWith('…') && !t.includes('dispon'), t);
  const long = titleWith('Camiseta básica de algodón premium extra larga para toda ocasión', 'Tienda Demo');
  assert.ok(long.length <= TITLE_MAX, long);
  assert.ok(long.endsWith('| Tienda Demo'));
  assert.equal(titleWith('Taza', 'Tienda Demo'), 'Taza | Tienda Demo');
});

test('seo: absoluteUrl descarta data: y completa rutas; safeJson protege el script', () => {
  assert.equal(absoluteUrl('/a.jpg', ORIGIN), 'https://tienda.com/a.jpg');
  assert.equal(absoluteUrl('data:image/webp;base64,AAA', ORIGIN), undefined);
  assert.equal(absoluteUrl(undefined, ORIGIN), undefined);
  assert.equal(absoluteUrl('//cdn.com/a.jpg', ORIGIN), 'https://cdn.com/a.jpg');
  const json = safeJson({ name: '</script><script>alert(1)</script>' });
  assert.ok(!json.includes('</script>'));
  assert.equal(JSON.parse(json).name, '</script><script>alert(1)</script>');
});

test('seo: locale e idioma', () => {
  assert.equal(localeFor(store.config), 'es_VE');
});

// ---------- SEO de producto ----------
const crumbsFor = (id: string) => [
  { name: 'Inicio', path: urls.home() },
  { name: prod(id).name, path: urls.product(prod(id).slug) },
];

test('productSeo: título, descripción automática, canonical, Open Graph y Google', () => {
  const p = prod('taza-ceramica'); // en oferta
  const seo = productSeo({ config: store.config, urls, origin: ORIGIN, product: p, crumbs: crumbsFor(p.id), categoryName: 'Cocina' });
  assert.equal(seo.title, 'Taza de cerámica | Tienda Demo');
  assert.equal(seo.canonical, 'https://tienda.com/demo/producto/taza-ceramica');
  assert.equal(seo.type, 'product');
  assert.equal(seo.noindex, false);
  assert.match(seo.image!, /^https:\/\/tienda\.com\/demo-assets\//);
  assert.ok(seo.description.length <= DESCRIPTION_MAX);
  assert.match(seo.description, /Precio: \$9/);
  assert.deepEqual(seo.product, { price: 9, currency: 'USD', availability: 'in stock' });
  const ld = seo.jsonLd[0] as any;
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.offers.price, '9.00');
  assert.equal(ld.offers.priceCurrency, 'USD');
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
  assert.ok(ld.image.every((u: string) => u.startsWith('https://')));
  assert.equal((seo.jsonLd[1] as any)['@type'], 'BreadcrumbList');
});

test('productSeo: agotado se marca como OutOfStock', () => {
  const p = prod('funda-telefono');
  assert.equal(p.inStock, false);
  const seo = productSeo({ config: store.config, urls, origin: ORIGIN, product: p, crumbs: crumbsFor(p.id) });
  assert.equal(seo.product!.availability, 'out of stock');
  assert.equal((seo.jsonLd[0] as any).offers.availability, 'https://schema.org/OutOfStock');
});

test('productSeo: los textos e imagen escritos por el comerciante mandan', () => {
  const p = { ...prod('vela-soja'), seo: { title: 'Vela de soja hecha a mano', description: 'Vela de 40 horas. Envíos en Maturín.', image: { src: '/mia.jpg', alt: 'Vela encendida' } } };
  const seo = productSeo({ config: store.config, urls, origin: ORIGIN, product: p, crumbs: crumbsFor(p.id) });
  assert.equal(seo.title, 'Vela de soja hecha a mano');
  assert.equal(seo.description, 'Vela de 40 horas. Envíos en Maturín.');
  assert.equal(seo.image, 'https://tienda.com/mia.jpg');
  assert.equal(seo.imageAlt, 'Vela encendida');
});

test('productSeo: con imagen data: (demo local) no la publica y usa la de la tienda', () => {
  const p = { ...prod('vela-soja'), image: { src: 'data:image/webp;base64,AAA', alt: 'x' }, gallery: [{ src: 'data:image/webp;base64,AAA', alt: 'x' }] };
  const seo = productSeo({ config: store.config, urls, origin: ORIGIN, product: p, crumbs: crumbsFor(p.id) });
  assert.ok(!seo.image?.startsWith('data:'));
  assert.equal((seo.jsonLd[0] as any).image, undefined);
});

test('autoProductDescription: puntuación y largo', () => {
  const d = autoProductDescription({ ...prod('vela-soja'), description: 'x'.repeat(400) }, store.config);
  assert.ok(d.length <= DESCRIPTION_MAX && d.endsWith('…'));
  const d2 = autoProductDescription(prod('gorra-lisa'), store.config);
  assert.match(d2, /^Visera curva\. Precio:/);
});

test('pageSeo: filtros no se indexan y siempre hay imagen y canonical', () => {
  const home = pageSeo({ config: store.config, urls, origin: ORIGIN, path: urls.home(), noindex: true, jsonLd: siteJsonLd(store.config, urls, ORIGIN) });
  assert.equal(home.noindex, true);
  assert.equal(home.canonical, 'https://tienda.com/demo');
  assert.equal(home.title, store.config.seo.title);
  assert.match(home.image!, /^https:\/\//);
  assert.deepEqual(home.jsonLd.map((j: any) => j['@type']), ['WebSite', 'Organization']);
  assert.equal(breadcrumbJsonLd([{ name: 'A', path: '/demo' }], ORIGIN).itemListElement instanceof Array, true);
});

// ---------- Página de producto ----------
test('categoryTrail y relatedProducts', () => {
  const trail = categoryTrail(store.categories, 'ropa-camisetas').map((c) => c.id);
  assert.deepEqual(trail, ['ropa', 'ropa-camisetas']);
  assert.deepEqual(categoryTrail(store.categories, 'no-existe'), []);
  const rel = relatedProducts(store.products, prod('camiseta-basica'), store.categories, 4);
  assert.ok(rel.length > 0 && rel.length <= 4);
  assert.ok(rel.every((p) => p.id !== 'camiseta-basica'));
  assert.ok(rel.every((p) => ['ropa-camisetas', 'ropa-abrigo', 'ropa-accesorios'].includes(p.categoryId)), 'solo de la misma familia');
  assert.equal(relatedProducts(store.products, prod('cuaderno-tapa-dura'), store.categories).length, 0, 'sin hermanos no inventa');
});

test('findProductBySlug: enlace actual, enlace anterior (redirige) y desconocido', () => {
  const products = [{ ...prod('taza-ceramica'), slug: 'taza-nueva', previousSlugs: ['taza-ceramica'] }, prod('vela-soja')];
  assert.deepEqual(findProductBySlug(products, 'taza-nueva'), { product: products[0], redirect: false });
  assert.deepEqual(findProductBySlug(products, 'taza-ceramica'), { product: products[0], redirect: true });
  assert.equal(findProductBySlug(products, 'nada'), null);
});

// ---------- Cambio de enlace del producto (panel) ----------
test('applySlugChange: guarda el enlace anterior y evita choques', () => {
  const same = applySlugChange({ slug: 'taza' }, 'Taza', []);
  assert.deepEqual(same, { slug: 'taza', previousSlugs: [] });
  assert.deepEqual(applySlugChange({ slug: 'taza' }, '', []), { slug: 'taza', previousSlugs: [] });
  const moved = applySlugChange({ slug: 'taza' }, 'Taza de cerámica grande', ['vela']);
  assert.deepEqual(moved, { slug: 'taza-de-ceramica-grande', previousSlugs: ['taza'] });
  const clash = applySlugChange({ slug: 'taza' }, 'vela', ['vela']);
  assert.equal(clash.slug, 'vela-2');
  const twice = applySlugChange({ slug: 'b', previousSlugs: ['a'] }, 'c', []);
  assert.deepEqual(twice.previousSlugs, ['a', 'b']);
  const back = applySlugChange({ slug: 'b', previousSlugs: ['a'] }, 'a', []);
  assert.deepEqual(back, { slug: 'a', previousSlugs: ['b'] }, 'volver a un enlace viejo lo quita de la lista');
});

test('repo local: cambiar el enlace deja la redirección lista para la tienda', async () => {
  const mem = new Map<string, string>();
  const repo = createLocalRepo({ storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, now: () => new Date(2026, 10, 27) });
  const p = (await repo.listProducts()).find((x) => x.slug === 'taza-ceramica')!;
  const saved = await repo.saveProduct({ ...draftFromProduct(p), slug: 'Taza Artesanal' });
  assert.equal(saved.slug, 'taza-artesanal');
  assert.deepEqual(saved.previousSlugs, ['taza-ceramica']);
  // El producto nuevo no puede robar un enlace anterior de otro
  const created = await repo.saveProduct({ ...draftFromProduct(p), id: undefined, slug: 'taza-ceramica', name: 'Otra taza' });
  assert.notEqual(created.slug, 'taza-ceramica');
  // Lo que verá la tienda
  const storefront = (await repo.listProducts()).map(toStorefrontProduct);
  assert.deepEqual(findProductBySlug(storefront, 'taza-ceramica')?.redirect, true);
  assert.equal(findProductBySlug(storefront, 'taza-artesanal')?.redirect, false);
});

test('seed del panel mantiene enlaces únicos', () => {
  const slugs = seedState(new Date(2026, 10, 27)).products.map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});
