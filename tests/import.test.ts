import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { detectDelimiter, parseCsv, toCsv } from '../src/lib/csv.ts';
import {
  IMPORT_LIMIT, analyzeImport, buildProducts, categoryKey, guessMapping, parseBool, parseCategoryPath, parseImages, parseOptions, templateCsv,
} from '../src/lib/product-import.ts';
import {
  attributesFrom, configFromRows, fieldsFromOptions, optionsFromFields, orderFromRow, packNotes, panelPlan, pricingFromRow,
  pricingToColumns, productFromRow, productToRow, settingsFromConfig, storagePath, storageUrl, unpackNotes,
} from '../src/lib/data/db-map.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import { seedState, createLocalRepo } from '../src/admin/repo-local.ts';
import * as S from '../src/admin/state.ts';
import type { AdminProduct } from '../src/admin/types.ts';

const NOW = new Date(2026, 10, 30, 12);
const seed = () => seedState(NOW);
const URL = 'https://abc.supabase.co';

// ---------- CSV ----------
test('csv: detecta coma, punto y coma y tabulador', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(detectDelimiter('"a;b",c,d'), ',', 'un separador entre comillas no cuenta');
});

test('csv: comillas, comillas dobles, saltos de línea dentro de la celda y BOM', () => {
  const r = parseCsv('﻿nombre;nota\r\n"Camiseta ""XL""";"línea 1\nlínea 2"\r\nTaza;ok\r\n');
  assert.deepEqual(r.rows, [['nombre', 'nota'], ['Camiseta "XL"', 'línea 1\nlínea 2'], ['Taza', 'ok']]);
  assert.equal(r.unclosedQuote, false);
  assert.deepEqual(r.lines, [1, 2, 4], 'las líneas reales (la celda con salto ocupa 2)');
});

test('csv: ignora filas vacías, conserva celdas vacías y avisa de comillas sin cerrar', () => {
  const r = parseCsv('a,b,c\n\n1,,3\n   \n');
  assert.deepEqual(r.rows, [['a', 'b', 'c'], ['1', '', '3']]);
  assert.equal(parseCsv('a,"b\nc').unclosedQuote, true);
});

test('csv: toCsv y parseCsv son inversos', () => {
  const rows = [['a;b', 'c"d', 'e\nf'], ['1', '', '3']];
  assert.deepEqual(parseCsv(toCsv(rows, ';'), ';').rows, rows);
});

// ---------- Importación: piezas ----------
test('import: reconoce columnas en español e inglés y no repite campos', () => {
  assert.deepEqual(guessMapping(['Nombre', 'PRECIO', 'Categoría', 'Inventario', 'foto', 'xyz']), ['name', 'price', 'category', 'stock', 'images', '']);
  assert.deepEqual(guessMapping(['name', 'price', 'price']), ['name', 'price', '']);
});

test('import: sí/no, categorías, imágenes y opciones', () => {
  assert.equal(parseBool('Sí'), true);
  assert.equal(parseBool('NO'), false);
  assert.equal(parseBool('quizás'), undefined);
  assert.deepEqual(parseCategoryPath('Ropa > Camisetas'), ['Ropa', 'Camisetas']);
  assert.deepEqual(parseCategoryPath('Hogar'), ['Hogar']);
  assert.deepEqual(parseImages('https://a.com/1.jpg | https://a.com/2.jpg foto.jpg'), { images: ['https://a.com/1.jpg', 'https://a.com/2.jpg'], ignored: ['foto.jpg'] });
  const o = parseOptions('Talla: S|M|L; Color: Rojo=#c0392b|Azul|Azul');
  assert.deepEqual(o.options, [
    { name: 'Talla', values: [{ label: 'S' }, { label: 'M' }, { label: 'L' }] },
    { name: 'Color', values: [{ label: 'Rojo', hex: '#C0392B' }, { label: 'Azul' }] },
  ]);
  assert.equal(parseOptions('sin formato').notes.length, 1);
});

// ---------- Importación: análisis ----------
const ctx = (over: Partial<Parameters<typeof analyzeImport>[1]> = {}) => {
  const s = seed();
  return { products: s.products, categories: s.categories, onExisting: 'update' as const, ...over };
};

test('import: archivo bueno con separador ; y precios con coma', () => {
  const a = analyzeImport('nombre;precio;stock;categoría\nLámpara nueva;1.234,50;5;Hogar\nVela;8;;Hogar > Velas', ctx());
  assert.equal(a.fatal.length, 0);
  assert.equal(a.counts.create, 2);
  assert.equal(a.rows[0]!.data.price, 1234.5);
  assert.equal(a.rows[0]!.data.stock, 5);
  assert.equal(a.rows[1]!.data.stock, undefined, 'stock vacío = sin control');
  assert.deepEqual(a.rows[1]!.category, ['Hogar', 'Velas']);
});

test('import: cada error queda en su fila y las demás siguen', () => {
  const a = analyzeImport('nombre,precio\nBueno,10\n,5\nSinPrecio,\nMalo,abc\nLargo,3', ctx());
  assert.deepEqual(a.rows.map((r) => r.status), ['ok', 'error', 'error', 'error', 'ok']);
  assert.equal(a.counts.error, 3);
  assert.equal(a.counts.create, 2);
  assert.equal(a.rows[1]!.line, 3, 'número de fila real del archivo');
  assert.match(a.rows[2]!.issues[0]!, /precio/i);
});

test('import: precio anterior inválido o menor genera aviso y se ignora', () => {
  const a = analyzeImport('nombre,precio,precio anterior\nAaa,10,8\nBbb,10,15', ctx());
  assert.equal(a.rows[0]!.status, 'warn');
  assert.equal(a.rows[0]!.data.compareAtPrice, undefined);
  assert.equal(a.rows[1]!.data.compareAtPrice, 15);
});

test('import: repetidos dentro del archivo se omiten (por SKU o por nombre)', () => {
  const a = analyzeImport('nombre,precio,sku\nAaa,1,X1\nBbb,2,X1\nCcc,3,\nccc,4,', ctx());
  assert.deepEqual(a.rows.map((r) => r.status), ['ok', 'skip', 'ok', 'skip']);
});

test('import: producto que ya existe se actualiza u omite según lo elegido', () => {
  const existing = seed().products[0]!;
  const csv = `nombre,precio\n${existing.name},99`;
  const up = analyzeImport(csv, ctx({ onExisting: 'update' }));
  assert.equal(up.rows[0]!.action, 'update');
  assert.equal(up.rows[0]!.matchId, existing.id);
  const skip = analyzeImport(csv, ctx({ onExisting: 'skip' }));
  assert.equal(skip.rows[0]!.status, 'skip');
  assert.equal(skip.counts.create + skip.counts.update, 0);
});

test('import: categorías nuevas (padre primero) y «General» cuando falta', () => {
  const a = analyzeImport('nombre,precio,categoría\nAaa,1,Juguetes > Madera\nBbb,2,\nCcc,3,Juguetes', ctx());
  assert.deepEqual(a.newCategories, [['Juguetes'], ['General'], ['Juguetes', 'Madera']].sort((x, y) => x.length - y.length));
  assert.equal(a.newCategories.filter((p) => p.length === 1 && p[0] === 'Juguetes').length, 1, 'el padre no se repite');
  assert.equal(analyzeImport('nombre,precio,categoría\nAaa,1,A > B > C', ctx()).rows[0]!.status, 'error');
});

test('import: sin fila de títulos usa el orden nombre, precio, stock, categoría', () => {
  const a = analyzeImport('Taza;8;10;Hogar\nVaso;5;2;Hogar', ctx());
  assert.equal(a.hasHeader, false);
  assert.equal(a.counts.create, 2);
  assert.equal(a.rows[0]!.data.stock, 10);
});

test('import: se puede forzar títulos y cambiar el significado de una columna', () => {
  const text = 'Producto X;Valor\nAaa;5';
  const a = analyzeImport(text, ctx({ hasHeader: true, mapping: ['name', 'price'] }));
  assert.equal(a.counts.create, 1);
  assert.equal(a.rows[0]!.data.price, 5);
});

test('import: errores de todo el archivo', () => {
  assert.match(analyzeImport('', ctx()).fatal[0]!, /No encontré datos/);
  assert.ok(analyzeImport('nombre\nA', ctx()).fatal.some((f) => /Precio/.test(f)));
  assert.ok(analyzeImport('nombre,precio', ctx()).fatal.some((f) => /solo tiene los títulos/.test(f)));
  const big = 'nombre,precio\n' + Array.from({ length: IMPORT_LIMIT + 1 }, (_, i) => `P${i},1`).join('\n');
  assert.ok(analyzeImport(big, ctx()).fatal.some((f) => /Máximo/.test(f)));
  assert.ok(analyzeImport('nombre,precio\n"A,1', ctx()).fatal.some((f) => /comillas/.test(f)));
});

test('import: 1000 filas se analizan rápido', () => {
  const big = 'nombre;precio;categoría\n' + Array.from({ length: 1000 }, (_, i) => `Producto ${i};${i + 1};Cat ${i % 7}`).join('\n');
  const t = Date.now();
  const a = analyzeImport(big, ctx());
  assert.equal(a.counts.create, 1000);
  assert.ok(Date.now() - t < 1500, 'tardó demasiado');
});

test('import: la plantilla se entiende a sí misma sin errores', () => {
  const a = analyzeImport(templateCsv(), ctx());
  assert.equal(a.counts.error, 0);
  assert.equal(a.counts.create + a.counts.update, 2);
  assert.equal(a.rows[0]!.data.options!.length, 2);
  assert.equal(a.rows[0]!.data.images!.length, 1);
  assert.equal(a.rows[0]!.data.compareAtPrice, 15);
});

// ---------- Importación: armado ----------
test('import: arma productos nuevos con ids, enlaces únicos y posiciones seguidas', () => {
  const c = ctx();
  const a = analyzeImport('nombre,precio,categoría,imágenes\nCamiseta Nueva,5,Hogar,https://x.com/a.jpg\nCamiseta Nueva 2,6,Hogar,\nLámpara,7,Cat Nueva,', c);
  let n = 0;
  const items = buildProducts(a, { products: c.products, categories: c.categories, createdCategoryIds: new Map([[categoryKey(['Cat Nueva']), 'cat-nueva-id']]), newId: () => `id-${(n += 1)}`, now: NOW });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((p) => p.id), ['id-1', 'id-2', 'id-3']);
  assert.equal(new Set(items.map((p) => p.slug)).size, 3);
  assert.equal(items[0]!.categoryId, c.categories.find((x) => x.name === 'Hogar')!.id);
  assert.equal(items[2]!.categoryId, 'cat-nueva-id');
  assert.equal(items[0]!.images[0]!.src, 'https://x.com/a.jpg');
  assert.equal(items[1]!.position, items[0]!.position + 1);
  assert.ok(items.every((p) => p.active && p.stock === null));
});

test('import: un nombre repetido recibe un enlace distinto al de un producto existente', () => {
  const c = ctx();
  const exist = c.products[0]!;
  const a = analyzeImport(`nombre,precio,sku\nOtro,1,NUEVO-1`, { ...c, products: [{ ...exist, name: 'Otro', sku: 'VIEJO' }] });
  const items = buildProducts(a, { products: [{ ...exist, slug: 'otro', name: 'Otro', sku: 'VIEJO' }], categories: c.categories, createdCategoryIds: new Map([[categoryKey(['General']), 'g']]), newId: () => 'n1', now: NOW });
  // «Otro» existe por nombre -> es actualización, no crea un producto con enlace repetido
  assert.equal(items.length, 1);
  assert.equal(items[0]!.id, exist.id);
});

test('import: actualizar cambia solo lo que trae el archivo', () => {
  const c = ctx();
  const exist = c.products[0]!;
  const a = analyzeImport(`nombre,precio,stock\n${exist.name},77,3`, c);
  const [u] = buildProducts(a, { products: c.products, categories: c.categories, createdCategoryIds: new Map(), newId: () => 'x', now: NOW });
  assert.equal(u!.id, exist.id);
  assert.equal(u!.price, 77);
  assert.equal(u!.stock, 3);
  assert.deepEqual(u!.images, exist.images, 'no toca las imágenes si el archivo no las trae');
  assert.equal(u!.description, exist.description);
  assert.equal(u!.categoryId, exist.categoryId);
});

test('import: filas con error u omitidas no generan productos', () => {
  const c = ctx();
  const a = analyzeImport('nombre,precio\nBien,1\n,2', c);
  const items = buildProducts(a, { products: c.products, categories: c.categories, createdCategoryIds: new Map([['general', 'g']]), newId: () => 'z', now: NOW });
  assert.equal(items.length, 1);
});

// ---------- Estado: la importación va por la cola ----------
test('estado: importar se ve al instante y se guarda en segundo plano', async () => {
  const m = new Map<string, string>();
  const r = createLocalRepo({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, now: () => NOW });
  S.repo.set(r);
  await S.login('owner@demo.local', 'demo');
  const before = get(S.products).length;
  const cat = get(S.categories)[0]!.id;
  const items: AdminProduct[] = Array.from({ length: 30 }, (_, i) => ({
    id: `imp-${i}`, name: `Importado ${i}`, slug: `importado-${i}`, price: i + 1, categoryId: cat, stock: null, active: true,
    images: [], options: [], specs: [], position: 1000 + i, updatedAt: NOW.toISOString(), createdAt: NOW.toISOString(),
  }));
  await S.importProducts(items);
  assert.equal(get(S.products).length, before + 30, 'visibles antes de llegar al servidor');
  assert.equal(get(S.sync).actions.length, 1, 'una sola acción en la cola, no 30');
  await S.settled();
  assert.equal(get(S.products).length, before + 30);
  assert.equal((await r.listProducts()).length, before + 30, 'ya está en el servidor');
  assert.equal(get(S.sync).actions.length, 0);
});

// ---------- Traductor a tu base de datos ----------
test('db: rutas y URLs de Storage van y vuelven', () => {
  const u = storageUrl(URL, 'product-images', 'tid/uuid/camiseta básica-1.webp');
  assert.equal(u, `${URL}/storage/v1/object/public/product-images/tid/uuid/camiseta%20b%C3%A1sica-1.webp`);
  assert.equal(storagePath(URL, 'product-images', u), 'tid/uuid/camiseta básica-1.webp');
  assert.equal(storageUrl(URL, 'product-images', 'https://otro.com/a.jpg'), 'https://otro.com/a.jpg');
  assert.equal(storagePath(URL, 'product-images', 'https://otro.com/a.jpg'), 'https://otro.com/a.jpg');
});

test('db: oferta = price_usd vigente + regular_price_usd + porcentaje', () => {
  assert.deepEqual(pricingToColumns(8, 10), { price_usd: 8, regular_price_usd: 10, offer_percent: 20 });
  assert.deepEqual(pricingToColumns(10, undefined), { price_usd: 10, regular_price_usd: null, offer_percent: null });
  assert.deepEqual(pricingToColumns(10, 5), { price_usd: 10, regular_price_usd: null, offer_percent: null }, 'un "anterior" menor no es oferta');
  assert.equal(pricingToColumns(1, 1000).offer_percent, 90, 'tope de tu base');
  const now = Date.parse('2026-11-30T12:00:00Z');
  assert.deepEqual(pricingFromRow({ price_usd: 8, regular_price_usd: 10 }, now), { price: 8, compareAtPrice: 10 });
  assert.deepEqual(pricingFromRow({ price_usd: 8, regular_price_usd: 10, offer_ends_at: '2026-11-29T00:00:00Z' }, now), { price: 10 }, 'oferta vencida');
  assert.deepEqual(pricingFromRow({ price_usd: 8, regular_price_usd: 10, offer_ends_at: '2026-12-29T00:00:00Z' }, now), { price: 8, compareAtPrice: 10 });
});

test('db: características — se conservan los campos de texto libre y las claves extra', () => {
  const fields = [
    { name: 'Talla', kind: 'select', options: ['S', 'M'], required: true },
    { name: 'Color', kind: 'radio', options: ['Rojo'], colors: { Rojo: '#ff0000' }, swatch: true },
    { name: 'Nombre grabado', kind: 'input', required: false },
  ];
  const row = { id: 'p1', name: 'X', slug: 'x', price_usd: 5, attributes: { fields, extra: 1 }, product_images: [] };
  const p = productFromRow(row, URL);
  assert.deepEqual(p.options.map((o) => [o.name, o.kind ?? 'select', o.required ?? false]), [['Talla', 'select', true], ['Color', 'radio', false]]);
  assert.equal(p.options[1]!.values[0]!.hex, '#ff0000');
  assert.equal(p.foreign!.fields.length, 1);
  const back = attributesFrom(p) as { fields: any[]; extra: number };
  assert.equal(back.extra, 1);
  assert.deepEqual(back.fields.map((f) => f.name), ['Nombre grabado', 'Talla', 'Color']);
  assert.equal(back.fields.find((f) => f.name === 'Color').kind, 'radio');
  assert.deepEqual(optionsFromFields(fieldsFromOptions(p.options)), p.options);
});

test('db: producto -> fila -> producto conserva todo', () => {
  const src: AdminProduct = {
    id: 'a1', name: 'Camiseta', slug: 'camiseta', previousSlugs: ['camisa'], subtitle: 'Suave', description: 'Texto', sku: 'C-1', badge: 'Nuevo',
    price: 8, compareAtPrice: 10, offerEndsAt: '2099-12-31T23:59:59.000Z', categoryId: 'cat1', stock: 4, active: false, position: 3, updatedAt: '2026-11-30T00:00:00Z', createdAt: '2026-11-01T00:00:00Z',
    images: [{ src: storageUrl(URL, 'product-images', 't/1/a.webp'), alt: 'Camiseta', thumb: storageUrl(URL, 'product-images', 't/1/a-thumb.webp') }, { src: 'https://x.com/b.jpg', alt: '' }],
    options: [{ name: 'Talla', values: [{ label: 'S' }, { label: 'M' }] }], specs: [{ label: 'Tela', value: 'Algodón' }],
    seo: { title: 'T' },
  };
  const row = productToRow(src, URL) as any;
  assert.equal(row.price_usd, 8);
  assert.equal(row.regular_price_usd, 10);
  assert.equal(row.offer_percent, 20);
  assert.equal(row.offer_ends_at, '2099-12-31T23:59:59.000Z');
  assert.equal(row.is_active, false);
  assert.deepEqual(row.images.map((i: any) => [i.full, i.thumb]), [['t/1/a.webp', 't/1/a-thumb.webp'], ['https://x.com/b.jpg', '']]);
  const dbRow = {
    ...row, category_id: row.category_id, regular_price_usd: row.regular_price_usd, updated_at: src.updatedAt, created_at: src.createdAt,
    product_images: row.images.map((i: any, k: number) => ({ path_full: i.full, path_thumb: i.thumb || i.full, alt: i.alt, sort_order: k })),
  };
  const back = productFromRow(dbRow, URL);
  assert.deepEqual({ ...back, images: back.images.map((i) => ({ ...i })) }, { ...src, images: [
    { src: src.images[0]!.src, alt: 'Camiseta', thumb: src.images[0]!.thumb },
    { src: 'https://x.com/b.jpg', alt: '' },
  ] }, 'sin foreign');
});

test('db: pedidos — notas, estado y renglones', () => {
  assert.equal(packNotes('Retiro en tienda', 'Sin cebolla'), 'Entrega: Retiro en tienda\nSin cebolla');
  assert.deepEqual(unpackNotes('Entrega: Delivery\nllamar antes'), { fulfillment: 'Delivery', note: 'llamar antes' });
  assert.deepEqual(unpackNotes('Entrega: Delivery'), { fulfillment: 'Delivery', note: undefined });
  assert.deepEqual(unpackNotes('solo nota'), { note: 'solo nota' });
  const o = orderFromRow({
    id: 'o1', public_code: 'A7K2QX', customer_name: 'Ana', customer_phone: '0414', notes: 'Entrega: Retiro', total_usd: '25.50', status: 'paid', created_at: '2026-11-30T10:00:00Z',
    order_items: [{ product_id: 'p1', name_snapshot: 'Taza', unit_price_usd_snapshot: '8.5', quantity: 3, attributes_snapshot: { Color: 'Rojo' } }],
  });
  assert.equal(o.code, 'A7K2QX');
  assert.equal(o.status, 'paid');
  assert.equal(o.total, 25.5);
  assert.deepEqual(o.items[0], { productId: 'p1', name: 'Taza', price: 8.5, quantity: 3, selections: { Color: 'Rojo' } });
  assert.equal(o.fulfillment, 'Retiro');
});

test('db: planes pro y max son premium en el panel', () => {
  assert.equal(panelPlan('basic'), 'basic');
  assert.equal(panelPlan('pro'), 'premium');
  assert.equal(panelPlan('max'), 'premium');
  assert.equal(panelPlan(undefined), 'basic');
});

const defaults = () => demoStorefront('mi-tienda').config;

test('db: la configuración usa la tasa del día y respeta show_bs', () => {
  const rate = { rate: 42.5, origin: 'bcv', date: '2026-11-30' };
  const on = configFromRows({ slug: 'mi-tienda', tenantName: 'Mi Tienda', settings: { whatsapp_number: '584141234567', show_bs: true, rate_mode: 'auto' }, rate, defaults: defaults() });
  assert.equal(on.money.secondary!.rate, 42.5);
  assert.equal(on.money.secondary!.mode, 'auto');
  assert.equal(on.checkout.phone, '584141234567');
  assert.equal(on.name, 'Mi Tienda');
  const off = configFromRows({ slug: 'mi-tienda', tenantName: 'Mi Tienda', settings: { show_bs: false }, rate, defaults: defaults() });
  assert.equal(off.money.secondary, undefined);
  const none = configFromRows({ slug: 'mi-tienda', tenantName: 'X', settings: { show_bs: true }, rate: { rate: null }, defaults: defaults() });
  assert.equal(none.money.secondary, undefined, 'sin tasa no se muestran bolívares');
});

test('db: datos viejos o inválidos en theme/content no rompen la tienda', () => {
  const cfg = configFromRows({
    slug: 's', tenantName: 'S', rate: null, defaults: defaults(),
    settings: { theme: { preset: 'inventado', accent: 'rojo', radius: 999, font: 'serif' }, content: { hero: { title: 'x' } } },
  });
  assert.equal(cfg.theme.accent, defaults().theme.accent);
  assert.equal(cfg.theme.radius, defaults().theme.radius);
  assert.equal(cfg.theme.font, 'serif');
  assert.notEqual(cfg.hero.title, 'x', 'content sin v:2 (formato viejo) se ignora');
});

test('db: guardar y leer la configuración da lo mismo (premium)', () => {
  const cfg = defaults();
  cfg.name = 'Nombre nuevo';
  cfg.checkout.phone = '+58 414-123 4567';
  cfg.assistant.knowledge = 'Envíos a todo el país';
  cfg.money.secondary = { symbol: 'Bs', rate: 50, mode: 'manual' };
  const patch = settingsFromConfig(cfg, { premium: true, rawContent: {}, rawTheme: {} }) as any;
  assert.equal(patch.whatsapp_number, '584141234567');
  assert.equal(patch.show_bs, true);
  assert.equal(patch.rate_mode, 'manual');
  assert.equal(patch.manual_rate, 50);
  assert.equal(patch.ai_info, 'Envíos a todo el país');
  assert.equal(patch.content.v, 2);
  assert.equal(patch.content.money.secondary.rate, undefined, 'la tasa no se guarda en content');
  assert.equal(patch.content.assistant.knowledge, undefined);
  const back = configFromRows({ slug: 'mi-tienda', tenantName: 'X', defaults: defaults(), rate: { rate: 50, date: '2026-11-30' }, settings: { ...patch, updated_at: '2026-11-30T00:00:00Z' } });
  assert.equal(back.name, 'Nombre nuevo');
  assert.equal(back.checkout.phone, '584141234567');
  assert.equal(back.assistant.knowledge, 'Envíos a todo el país');
  assert.deepEqual(back.theme, cfg.theme);
  assert.deepEqual(back.hero, cfg.hero);
  assert.deepEqual(back.sections, cfg.sections);
});

test('db: plan básico no escribe claves premium (la base también las vigila)', () => {
  const cfg = defaults();
  cfg.theme = { ...cfg.theme, accent: '#112233', radius: 2 };
  cfg.sections = ['hero'] as any;
  cfg.assistant.knowledge = 'intento';
  const rawContent = { v: 2, about: { title: 'guardado' } };
  const patch = settingsFromConfig(cfg, { premium: false, rawContent, rawTheme: { radius: 12 } }) as any;
  assert.equal(patch.theme.accent, '#112233', 'el color de acento sí');
  assert.equal(patch.theme.radius, 12, 'lo demás queda como estaba');
  assert.deepEqual(patch.content.sections, ['hero'], 'mostrar/ocultar secciones sí es del plan básico');
  assert.deepEqual(patch.content.about, { title: 'guardado' });
  assert.equal('ai_info' in patch, false);
});

test('db: manual sin tasa válida vuelve a automática (la base exige manual_rate)', () => {
  const cfg = defaults();
  cfg.money.secondary = { symbol: 'Bs', rate: 0, mode: 'manual' };
  const patch = settingsFromConfig(cfg, { premium: true, rawContent: {}, rawTheme: {} }) as any;
  assert.equal(patch.rate_mode, 'auto');
  assert.equal('manual_rate' in patch, false);
});

test('configFromRows: secciones/menú con formato desconocido vuelven a los valores por defecto', () => {
  const d = defaults();
  const bad = configFromRows({ slug: 'x', tenantName: 'X', settings: { content: { v: 2, sections: ['hero', { id: 'a' }, 'zzz', 3, 'about'], nav: [{ foo: 1 }] } }, rate: null, defaults: d });
  assert.deepEqual(bad.sections, d.sections);
  assert.deepEqual(bad.nav, d.nav);
  const ok = configFromRows({ slug: 'x', tenantName: 'X', settings: { content: { v: 2, sections: ['about', 'hero'] } }, rate: null, defaults: d });
  assert.deepEqual(ok.sections, ['about', 'hero']);
  const dup = configFromRows({ slug: 'x', tenantName: 'X', settings: { content: { v: 2, sections: ['hero', 'hero'] } }, rate: null, defaults: d });
  assert.deepEqual(dup.sections, d.sections);
});

test('db-map: lead time por producto viaja en attributes.meta y vuelve igual', () => {
  const base = { name: 'X', slug: 'x', price: 5, categoryId: 'c', stock: 3, active: true, images: [], options: [], specs: [], position: 0, updatedAt: '' } as never;
  const attrs = attributesFrom({ ...(base as object), leadTime: 12.4 } as never);
  assert.equal((attrs.meta as Record<string, unknown>).leadTime, 12);
  const back = productFromRow({ id: 'i', name: 'X', slug: 'x', price_usd: 5, stock: 3, is_active: true, attributes: attrs, updated_at: '' }, 'https://x.supabase.co');
  assert.equal(back.leadTime, 12);
  assert.equal(attributesFrom({ ...(base as object) } as never).meta, undefined);
});

test('configFromRows/settingsFromConfig: ajustes de inventario se guardan en content y vuelven', () => {
  const d = defaults();
  const cfg = configFromRows({ slug: 'x', tenantName: 'X', settings: { content: { v: 2, inventory: { leadTime: 10, windowDays: 60 } } }, rate: null, defaults: d });
  assert.equal(cfg.inventory?.leadTime, 10);
  const row = settingsFromConfig(cfg, { premium: false, rawContent: { v: 2 }, rawTheme: {} });
  assert.deepEqual((row.content as Record<string, unknown>).inventory, { leadTime: 10, windowDays: 60 });
});
