import { test } from 'node:test';
import assert from 'node:assert/strict';

import { demoStorefront } from '../src/lib/data/demo.ts';
import { resolveTenantSlug } from '../src/lib/data/index.ts';
import {
  buildCategoryTree,
  buildPriceHistogram,
  categoryLabel,
  countActiveFilters,
  DEFAULT_FILTERS,
  descendantIds,
  filterByPriceRange,
  filterProducts,
  filtersFromParams,
  filtersToParams,
  matchesQuery,
  matchesWords,
  normalizePriceRange,
  normalizeText,
  priceBounds,
  queryWords,
  resolveCatalogView,
  searchCatalogPreview,
  slugifyText,
  stripDiacritics,
} from '../src/lib/filters.ts';
import { addItem, cartKey, cartMetrics, changeQuantity, sanitizeCart } from '../src/lib/cart.ts';
import { formatPrice, formatSecondary, splitHighlight } from '../src/lib/format.ts';
import {
  buildOrderMessage,
  buildWhatsAppUrl,
  makeOrderCode,
  normalizePhone,
  validateCheckout,
} from '../src/lib/whatsapp.ts';
import {
  BG_TONES, THEME_PRESETS, accessibleAccent, buildThemeVars, contrastRatio, ensureContrast, googleFontHref,
  normalizePreset, readableOn,
} from '../src/lib/theme.ts';
import { buildInternalDestinations, isExternalHref, normalizeExternalHref } from '../src/lib/urls.ts';

const store = demoStorefront();
const { products, categories, config } = store;
const byId = (id: string) => products.find((p) => p.id === id)!;

// ---------- Filtros ----------

test('normalizeText y stripDiacritics quitan tildes y preservan/normalizan caja', () => {
  assert.equal(stripDiacritics('Árbol Ñandú'), 'Arbol Nandu');
  assert.equal(normalizeText('  CAMISETA Ñandú Áé '), 'camiseta nandu ae');
  assert.equal(slugifyText('  Camiseta Ñandú 100%! '), 'camiseta-nandu-100');
  assert.equal(slugifyText('!!!', 10, 'fallback'), 'fallback');
});

test('queryWords, matchesWords y matchesQuery encuentran todas las palabras sin tildes', () => {
  assert.deepEqual(queryWords('  Taza   Cerámica '), ['taza', 'ceramica']);
  assert.deepEqual(queryWords('   '), []);
  assert.equal(matchesWords(['taza', 'ceramica'], ['Taza artesanal', 'Hecha en cerámica']), true);
  assert.equal(matchesWords(['taza', 'vidrio'], ['Taza artesanal', 'cerámica']), false);
  assert.equal(matchesQuery('lavanda vela', ['Vela de soja', 'Aroma lavanda']), true);
});

test('categoryLabel y filterByPriceRange reutilizables', () => {
  assert.equal(categoryLabel(categories, 'offers'), 'Ofertas');
  assert.equal(categoryLabel(categories, 'ropa'), 'Ropa');
  assert.equal(categoryLabel(categories, 'desconocida'), 'desconocida');
  const ranged = filterByPriceRange(products, 10, 15);
  assert.ok(ranged.length > 0 && ranged.every((p) => p.price >= 10 && p.price <= 15));
  assert.equal(filterByPriceRange(products, null, null).length, products.length);
});

test('resolveCatalogView iguala filterProducts y conserva rango de categoría cuando búsqueda vacía resultados', () => {
  const filters = { ...DEFAULT_FILTERS, category: 'ropa', minPrice: 12, maxPrice: 20, sort: 'price-asc' as const };
  const view = resolveCatalogView(products, categories, filters);
  const direct = filterProducts(products, categories, filters);
  assert.deepEqual(view.results.map((p) => p.id), direct.map((p) => p.id));
  assert.deepEqual(view.bounds, priceBounds(view.pricePool));

  const emptySearch = resolveCatalogView(products, categories, {
    ...DEFAULT_FILTERS,
    category: 'ropa',
    query: 'inexistente-xyz',
  });
  assert.equal(emptySearch.results.length, 0);
  assert.ok(emptySearch.pricePool.length > 0);
  assert.deepEqual(
    emptySearch.bounds,
    priceBounds(filterProducts(products, categories, { ...DEFAULT_FILTERS, category: 'ropa' })),
  );
});

test('una categoría padre incluye los productos de sus hijas', () => {
  const ids = descendantIds(categories, 'ropa');
  assert.ok(ids.has('ropa-camisetas') && ids.has('ropa-abrigo'));
  const result = filterProducts(products, categories, { ...DEFAULT_FILTERS, category: 'ropa' });
  assert.deepEqual(
    result.map((p) => p.id).sort(),
    ['bolso-tela', 'camiseta-basica', 'gorra-lisa', 'sudadera-capucha'],
  );
});

test('descendantIds no se cuelga con ciclos', () => {
  const cyc = [
    { id: 'a', name: 'A', parentId: 'b' },
    { id: 'b', name: 'B', parentId: 'a' },
  ];
  assert.deepEqual([...descendantIds(cyc, 'a')].sort(), ['a', 'b']);
});

test('el árbol oculta categorías sin productos', () => {
  const tree = buildCategoryTree(categories, products);
  assert.ok(!tree.some((n) => n.id === 'proximamente'));
  const ropa = tree.find((n) => n.id === 'ropa')!;
  assert.equal(ropa.count, 4);
  assert.equal(ropa.children.length, 3);
});

test('categoría "offers" y filtro solo ofertas muestran lo mismo', () => {
  const a = filterProducts(products, categories, { ...DEFAULT_FILTERS, category: 'offers' });
  const b = filterProducts(products, categories, { ...DEFAULT_FILTERS, onlyOffers: true });
  assert.deepEqual(a.map((p) => p.id), b.map((p) => p.id));
  assert.equal(a.length, 3);
});

test('la búsqueda ignora tildes y exige todas las palabras', () => {
  const r1 = filterProducts(products, categories, { ...DEFAULT_FILTERS, query: 'CERAMICA' });
  assert.deepEqual(r1.map((p) => p.id), ['taza-ceramica']);
  const r2 = filterProducts(products, categories, { ...DEFAULT_FILTERS, query: 'taza zzz' });
  assert.equal(r2.length, 0);
  // busca también dentro de las opciones (aroma)
  const r3 = filterProducts(products, categories, { ...DEFAULT_FILTERS, query: 'lavanda' });
  assert.deepEqual(r3.map((p) => p.id), ['vela-soja']);
});

test('rango de precio y orden', () => {
  const r = filterProducts(products, categories, { ...DEFAULT_FILTERS, minPrice: 10, maxPrice: 18, sort: 'price-desc' });
  assert.deepEqual(r.map((p) => p.price), [18, 16, 15, 14, 12, 10]);
});

test('solo disponibles saca los agotados', () => {
  const r = filterProducts(products, categories, { ...DEFAULT_FILTERS, onlyInStock: true });
  assert.ok(!r.some((p) => p.id === 'funda-telefono'));
});

test('countActiveFilters cuenta solo lo que no es por defecto', () => {
  assert.equal(countActiveFilters(DEFAULT_FILTERS), 0);
  assert.equal(countActiveFilters({ ...DEFAULT_FILTERS, category: 'ropa', onlyOffers: true, minPrice: 5 }), 3);
});

test('URL <-> filtros es reversible y descarta basura', () => {
  const f = { ...DEFAULT_FILTERS, category: 'hogar', query: 'vela', minPrice: 5, maxPrice: 20, onlyOffers: true, sort: 'price-asc' as const };
  const back = filtersFromParams(filtersToParams(f), categories);
  assert.deepEqual(back, f);

  const junk = filtersFromParams(new URLSearchParams('categoria=nope&min=abc&max=-4&orden=hack'), categories);
  assert.deepEqual(junk, DEFAULT_FILTERS);
});

test('priceBounds redondea hacia afuera', () => {
  const b = priceBounds(products);
  assert.equal(b.min, 5);
  assert.equal(b.max, 42);
  assert.deepEqual(priceBounds([]), { min: 0, max: 0 });
});

test('buildPriceHistogram calcula concentración, rango activo y normalización', () => {
  const full = buildPriceHistogram(products, null, null);
  assert.equal(full.min, 5);
  assert.equal(full.max, 42);
  assert.equal(full.totalCount, products.length);
  assert.equal(full.inRangeCount, products.length);
  assert.equal(full.bins.reduce((sum, b) => sum + b.count, 0), products.length);
  assert.ok(full.bins.every((b) => b.inRange));
  assert.ok(full.bins.some((b) => b.heightPct === 100));

  const narrowed = buildPriceHistogram(products, 10, 20);
  assert.equal(narrowed.effectiveMin, 10);
  assert.equal(narrowed.effectiveMax, 20);
  assert.ok(narrowed.inRangeCount < products.length);
  assert.ok(narrowed.bins.some((b) => !b.inRange));
  assert.ok(narrowed.bins.some((b) => b.inRange && b.count > 0));

  const single = buildPriceHistogram([byId('taza-ceramica')], null, null);
  assert.equal(single.min, single.max);
  assert.equal(single.bins.length, 1);
  assert.equal(single.bins[0]!.heightPct, 100);

  assert.equal(buildPriceHistogram([], null, null).bins.length, 0);

  assert.deepEqual(normalizePriceRange(5, 42, { min: 5, max: 42 }), { minPrice: null, maxPrice: null });
  assert.deepEqual(normalizePriceRange(25, 12, { min: 5, max: 42 }), { minPrice: 12, maxPrice: 25 });
  assert.deepEqual(normalizePriceRange(1, 50, { min: 5, max: 42 }), { minPrice: null, maxPrice: null });
});

test('searchCatalogPreview: sugerencias vacías disponibles y coincidencias filtradas', () => {
  const idle = searchCatalogPreview(products, categories, '   ');
  assert.equal(idle.hasQuery, false);
  assert.ok(idle.items.length > 0 && idle.items.length <= 4);
  assert.ok(idle.items.every((p) => p.inStock));

  const hit = searchCatalogPreview(products, categories, 'ceramica');
  assert.equal(hit.hasQuery, true);
  assert.equal(hit.total, 1);
  assert.equal(hit.items[0]!.id, 'taza-ceramica');

  const miss = searchCatalogPreview(products, categories, 'inexistente-xyz');
  assert.equal(miss.hasQuery, true);
  assert.equal(miss.total, 0);
  assert.deepEqual(miss.items, []);
});

// ---------- Carrito ----------

test('el mismo producto con distintas opciones son renglones distintos', () => {
  const p = byId('camiseta-basica');
  let items = addItem([], p, { Talla: 'M' });
  items = addItem(items, p, { Talla: 'M' });
  items = addItem(items, p, { Talla: 'L' });
  assert.equal(items.length, 2);
  assert.equal(items[0]!.quantity, 2);
  assert.equal(cartKey(p.id, { b: '2', a: '1' }), cartKey(p.id, { a: '1', b: '2' }));
});

test('no se pueden añadir productos agotados', () => {
  assert.deepEqual(addItem([], byId('funda-telefono')), []);
});

test('cambiar cantidad a 0 elimina el renglón y el tope es 99', () => {
  let items = addItem([], byId('taza-ceramica'));
  items = changeQuantity(items, 'taza-ceramica', 500);
  assert.equal(items[0]!.quantity, 99);
  items = changeQuantity(items, 'taza-ceramica', -500);
  assert.equal(items.length, 0);
});

test('totales sin errores de decimales y envío gratis', () => {
  let items = addItem([], byId('jabon-artesanal'), {}, 3); // 3 x 5
  items = addItem(items, byId('crema-manos'), {}, 1); // 7
  const m = cartMetrics(items, 60);
  assert.equal(m.subtotal, 22);
  assert.equal(m.itemCount, 4);
  assert.deepEqual(m.freeShipping, { reached: false, remaining: 38, percent: 37 });
  assert.equal(cartMetrics(items).freeShipping, null);
  assert.equal(cartMetrics(addItem([], byId('manta-tejida'), {}, 2), 60).freeShipping!.reached, true);
});

test('sanitizeCart descarta datos manipulados', () => {
  const raw = [
    { key: 'a', productId: 'a', name: 'A', price: 5, quantity: 2, image: { src: '/x', alt: 'x' }, selections: { Talla: 'M', Mal: 3 } },
    { key: 'b', productId: 'b', name: 'B', price: -1, quantity: 1 },
    { key: 'c', productId: 'c', name: 'C', price: 1, quantity: 1.5 },
    'basura',
    null,
  ];
  const clean = sanitizeCart(raw);
  assert.equal(clean.length, 1);
  assert.deepEqual(clean[0]!.selections, { Talla: 'M' });
  assert.deepEqual(sanitizeCart('no soy un arreglo'), []);
});

// ---------- Formato ----------

test('formato de precios con tasa en bolívares', () => {
  assert.equal(formatPrice(12, config.money), '$12');
  assert.equal(formatPrice(12.5, config.money), '$12,50');
  assert.equal(formatSecondary(10, config.money), 'Bs 365,00');
  assert.equal(formatSecondary(10, { ...config.money, secondary: undefined }), null);
  assert.equal(formatSecondary(10, { ...config.money, secondary: { symbol: 'Bs', rate: 0 } }), null);
});

test('splitHighlight resalta entre asteriscos y tolera errores', () => {
  assert.deepEqual(splitHighlight('Hola *mundo* feliz'), [
    { text: 'Hola ', highlight: false },
    { text: 'mundo', highlight: true },
    { text: ' feliz', highlight: false },
  ]);
  assert.deepEqual(splitHighlight('Sin cerrar *esto'), [{ text: 'Sin cerrar esto', highlight: false }]);
  assert.deepEqual(splitHighlight('Normal'), [{ text: 'Normal', highlight: false }]);
});

// ---------- WhatsApp ----------

test('normalizePhone entiende formatos venezolanos e internacionales', () => {
  assert.equal(normalizePhone('0414-123.4567'), '584141234567');
  assert.equal(normalizePhone('+58 414 123 4567'), '584141234567');
  assert.equal(normalizePhone('00584141234567'), '584141234567');
  assert.equal(normalizePhone('4141234567'), '584141234567');
  assert.equal(normalizePhone('573001234567'), '573001234567');
});

test('el código de pedido tiene 6 caracteres legibles', () => {
  for (let i = 0; i < 50; i += 1) assert.match(makeOrderCode(), /^[A-HJ-NP-Z2-9]{6}$/);
});

test('el mensaje del pedido incluye todo y el enlace está codificado', () => {
  let items = addItem([], byId('camiseta-basica'), { Talla: 'M', Color: 'Arena' }, 2);
  items = addItem(items, byId('taza-ceramica'));
  const subtotal = cartMetrics(items).subtotal;
  const msg = buildOrderMessage({
    storeName: 'Tienda Demo', code: 'ABC234', customerName: ' Ana ', fulfillment: 'Delivery',
    note: 'Calle 5 & más', items, subtotal, money: config.money,
  });
  assert.match(msg, /#ABC234/);
  assert.match(msg, /2 × Camiseta básica de algodón \(Talla: M · Color: Arena\) — \$36/);
  assert.match(msg, /Total: \$45 \(Bs 1\.642,50\)/);
  assert.match(msg, /Nombre: Ana/);
  const url = buildWhatsAppUrl('0414-1234567', msg);
  assert.ok(url.startsWith('https://wa.me/584141234567?text='));
  assert.ok(!url.includes(' ') && !url.includes('\n'));
  assert.equal(decodeURIComponent(url.split('text=')[1]!), msg);
});

test('un pedido enorme se recorta para no romper el enlace', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({
    key: `k${i}`, productId: `p${i}`, name: `Producto largo número ${i}`, price: 1,
    image: { src: '', alt: '' }, selections: {}, quantity: 1,
  }));
  const msg = buildOrderMessage({ storeName: 'T', code: 'AAAAAA', customerName: 'Ana', items, subtotal: 200, money: config.money });
  assert.ok(msg.length <= 1700);
  assert.match(msg, /producto\(s\) más/);
  assert.match(msg, /Nombre: Ana/); // el pie no se pierde
});

test('validación del checkout', () => {
  assert.deepEqual(validateCheckout({ name: 'A', fulfillment: '', note: '' }, ['Retiro']).errors, {
    name: 'Escribe tu nombre para que sepamos quién eres.',
    fulfillment: 'Elige cómo quieres recibir tu pedido.',
  });
  assert.equal(validateCheckout({ name: 'Ana', fulfillment: '', note: '' }, []).valid, true);
  assert.equal(validateCheckout({ name: 'Ana', fulfillment: 'Retiro', note: '' }, ['Retiro']).valid, true);
});

// ---------- Tema ----------

test('texto legible sobre cualquier acento', () => {
  for (const requested of ['#2F6F5E', '#FFD400', '#FFFFFF', '#000000', '#E91E63', '#7C4DFF', '#FF7A00']) {
    const accent = accessibleAccent(requested);
    const on = readableOn(accent);
    assert.ok(contrastRatio(accent, on) >= 4.5, `${requested} -> ${accent} sobre ${on}`);
  }
});

test('el acento usado como texto cumple contraste AA en ambos modos (claro/oscuro) y sus 3 fondos', () => {
  assert.deepEqual(THEME_PRESETS.map((p) => p.id), ['light', 'dark']);
  assert.equal(BG_TONES.light.length, 3);
  assert.equal(BG_TONES.dark.length, 3);
  assert.equal(normalizePreset('minimal'), 'light');
  assert.equal(normalizePreset('warm'), 'light');
  assert.equal(normalizePreset('night'), 'dark');

  for (const preset of ['light', 'dark'] as const) {
    for (const tone of BG_TONES[preset]) {
      for (const accent of ['#FFD400', '#2F6F5E', '#E91E63', '#3A8ED6', '#111111']) {
        const vars = buildThemeVars({
          ...config.theme,
          preset,
          bgTone: tone.id,
          accent,
          secondaryColor: '#0EA5E9',
          headingColor: preset === 'light' ? '#FFEB3B' : '#1E293B',
          headerBg: '#1E1B4B',
        });
        assert.ok(contrastRatio(vars['--accent-ink']!, vars['--bg']!) >= 4.5, `${preset}/${tone.id} ${accent}`);
        assert.ok(contrastRatio(vars['--accent']!, vars['--on-accent']!) >= 4.5, `botón ${preset}/${tone.id} ${accent}`);
        for (const bg of ['--surface', '--card-bg', '--accent-soft']) {
          assert.ok(contrastRatio(vars['--accent-ink']!, vars[bg]!) >= 4.5, `ink sobre ${bg} ${preset}/${tone.id} ${accent}`);
        }
        assert.ok(contrastRatio(vars['--danger']!, vars['--surface']!) >= 4.5, `danger ${preset}/${tone.id}`);
        assert.ok(contrastRatio(vars['--muted']!, vars['--bg']!) >= 4.5, `muted ${preset}/${tone.id}`);
        assert.ok(contrastRatio(vars['--text']!, vars['--bg']!) >= 7, `text ${preset}/${tone.id}`);
        assert.ok(contrastRatio(vars['--heading-color']!, vars['--bg']!) >= 4.5, `heading ${preset}/${tone.id}`);
        assert.ok(contrastRatio(vars['--header-text']!, vars['--header-bg']!) >= 4.5, `header ${preset}/${tone.id}`);
        assert.ok(contrastRatio(vars['--header-muted']!, vars['--header-bg']!) >= 4.5, `headerMuted ${preset}/${tone.id}`);
      }
    }
  }
  for (const grayHeader of ['#D4D4D8', '#808080', '#707070', '#52525B', '#27272A']) {
    const vars = buildThemeVars({ ...config.theme, headerBg: grayHeader });
    assert.ok(contrastRatio(vars['--header-text']!, vars['--header-bg']!) >= 4.5, `gray header text ${grayHeader}`);
    assert.ok(contrastRatio(vars['--header-muted']!, vars['--header-bg']!) >= 4.5, `gray header muted ${grayHeader}`);
  }
  assert.ok(contrastRatio(ensureContrast('#FFFF00', '#FFFFFF'), '#FFFFFF') >= 4.5);
});

test('el tema se protege de valores inválidos y Google Fonts limpia nombres', () => {
  const vars = buildThemeVars({ ...config.theme, accent: 'rojo', radius: 999, headingColor: 'nope' });
  assert.equal(vars['--accent'], '#2F6F5E');
  assert.equal(vars['--radius'], '28px');
  assert.equal(vars['--heading-color'], BG_TONES.light[0]!.text);
  assert.equal(
    googleFontHref('Plus Jakarta Sans'),
    'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
  );
  assert.equal(googleFontHref('x";}</style><script>'), null);
});

test('destinos del Hero: valida URLs externas y arma opciones internas de navegación', () => {
  assert.equal(isExternalHref('https://ejemplo.com'), true);
  assert.equal(isExternalHref('/catalogo'), false);
  assert.deepEqual(normalizeExternalHref('ejemplo.com/promo'), { ok: true, href: 'https://ejemplo.com/promo' });
  assert.equal(normalizeExternalHref('javascript:alert(1)').ok, false);
  assert.equal(normalizeExternalHref('data:text/html,hi').ok, false);
  const internal = buildInternalDestinations(categories, store.collections);
  assert.ok(internal.some((d) => d.value === '/catalogo' && d.group === 'Páginas'));
  assert.ok(internal.some((d) => d.value === '#catalogo' && d.group === 'Secciones del inicio'));
  assert.ok(internal.some((d) => d.group === 'Categorías'));
  assert.ok(internal.some((d) => d.group === 'Colecciones'));
});

// ---------- Tenant ----------

test('resolveTenantSlug lee el subdominio', () => {
  assert.equal(resolveTenantSlug('tienda-uno.midominio.com'), 'tienda-uno');
  assert.equal(resolveTenantSlug('localhost:4321', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('www.midominio.com', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('abc.pages.dev', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('127.0.0.1', 'demo'), 'demo');
});

// ---------- Datos demo coherentes ----------

test('los datos demo son consistentes', () => {
  const ids = new Set(products.map((p) => p.id));
  const cats = new Set(categories.map((c) => c.id));
  for (const c of store.collections) for (const id of c.productIds) assert.ok(ids.has(id), `${c.id} -> ${id}`);
  for (const p of products) assert.ok(cats.has(p.categoryId), p.id);
  for (const c of categories) assert.ok(c.parentId === null || cats.has(c.parentId), c.id);
  assert.equal(ids.size, products.length);
});
