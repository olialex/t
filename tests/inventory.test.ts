import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInventory, cycleCountList, normalizeInventory, purchaseCsv, DEFAULT_INVENTORY, type InvOrder, type InvProduct } from '../src/lib/inventory.ts';
import { buildRecommendedFeed, sliceDiscoveryFeed } from '../src/lib/collection-discovery.ts';

const now = new Date('2026-12-01T12:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const prod = (id: string, over: Partial<InvProduct> = {}): InvProduct => ({ id, name: `P-${id}`, stock: 100, active: true, price: 10, createdAt: daysAgo(120), ...over });
const order = (status: string, productId: string, quantity: number, price = 10, at = 5): InvOrder => ({ status, createdAt: daysAgo(at), items: [{ productId, quantity, price }] });
const row = (rep: ReturnType<typeof buildInventory>, id: string) => rep.rows.find((r) => r.id === id)!;

test('normalizeInventory: valores raros vuelven a rangos válidos', () => {
  assert.deepEqual(normalizeInventory(undefined), DEFAULT_INVENTORY);
  const n = normalizeInventory({ windowDays: 5000, leadTime: -3, safetyA: NaN as never, safetyB: '4' as never });
  assert.equal(n.windowDays, 180);
  assert.equal(n.leadTime, 0);
  assert.equal(n.safetyA, DEFAULT_INVENTORY.safetyA);
  assert.equal(n.safetyB, 4);
});

test('ABC por ingresos: el que cruza el 80 % sigue siendo A; sin ventas = C', () => {
  const rep = buildInventory(
    [prod('a'), prod('b'), prod('c'), prod('d')],
    [order('completed', 'a', 80), order('paid', 'b', 15), order('confirmed', 'c', 5)],
    undefined, now,
  );
  assert.equal(row(rep, 'a').abc, 'A');
  assert.equal(row(rep, 'b').abc, 'B');
  assert.equal(row(rep, 'c').abc, 'C');
  assert.equal(row(rep, 'd').abc, 'C');
  assert.equal(rep.counts.A, 1);
});

test('solo cuentan ventas confirmadas/pagadas/completadas dentro de la ventana; las canceladas y pendientes no', () => {
  const rep = buildInventory([prod('a')], [order('cancelled', 'a', 50), order('pending', 'a', 50), order('completed', 'a', 3, 10, 40), order('paid', 'a', 6, 10, 2)], { windowDays: 30 }, now);
  assert.equal(row(rep, 'a').sold, 6);
});

test('venta diaria, comprometido y cobertura', () => {
  // 30 unidades vendidas en 30 días = 1/día. Stock 40, 10 comprometidos en pedidos abiertos → disponible 30, cobertura 30 días.
  const rep = buildInventory([prod('a', { stock: 40 })], [order('completed', 'a', 30, 10, 3), order('pending', 'a', 4), order('paid', 'a', 6)], { windowDays: 30 }, now);
  const r = row(rep, 'a');
  assert.equal(r.committed, 10); // pendiente 4 + pagado 6
  assert.equal(r.available, 30);
  assert.ok(Math.abs(r.vdp - 36 / 30) < 1e-9); // 30 completado + 6 pagado
});

test('producto nuevo: la venta diaria se divide por los días que lleva, no por toda la ventana', () => {
  const rep = buildInventory([prod('a', { createdAt: daysAgo(5) })], [order('completed', 'a', 10, 10, 1)], { windowDays: 30 }, now);
  assert.equal(row(rep, 'a').vdp, 2);
});

test('semáforo: crítico < lead time; preventivo hasta lead time + seguridad + 5; óptimo después', () => {
  const cfg = { windowDays: 30, leadTime: 7, safetyA: 5, safetyB: 3, safetyC: 2 };
  // Un solo producto vendido → clase A (seguridad 5). VDP = 30/30 = 1.
  const mk = (stock: number) => row(buildInventory([prod('a', { stock })], [order('completed', 'a', 30)], cfg, now), 'a');
  assert.equal(mk(6).state, 'critical');   // 6 días < 7
  assert.equal(mk(7).state, 'prevent');    // 7 días
  assert.equal(mk(17).state, 'prevent');   // 7 + 5 + 5 = 17
  assert.equal(mk(18).state, 'ok');
  assert.equal(mk(0).state, 'out');
  const crit = mk(6);
  assert.equal(crit.rop, 12);              // 1×7 + 1×5
  assert.equal(crit.suggested, 20); // (7 + 5 + 14) − 6 disponibles
});

test('lead time propio del producto manda sobre el general', () => {
  const rep = buildInventory([prod('a', { stock: 20, leadTime: 30 })], [order('completed', 'a', 30)], { windowDays: 30, leadTime: 7 }, now);
  assert.equal(row(rep, 'a').leadTime, 30);
  assert.equal(row(rep, 'a').state, 'critical');
});

test('sin ventas = idle; sin control de stock = untracked; comprometido mayor al físico = agotado', () => {
  const rep = buildInventory([prod('idle'), prod('free', { stock: null }), prod('over', { stock: 2 })], [order('pending', 'over', 5)], undefined, now);
  assert.equal(row(rep, 'idle').state, 'idle');
  assert.equal(row(rep, 'free').state, 'untracked');
  assert.equal(row(rep, 'free').available, null);
  assert.equal(row(rep, 'over').state, 'out');
  assert.equal(row(rep, 'over').available, -3);
});

test('el orden pone lo urgente primero', () => {
  const rep = buildInventory([prod('ok', { stock: 1000 }), prod('crit', { stock: 3 }), prod('out', { stock: 0 })], [order('completed', 'ok', 30), order('completed', 'crit', 30), order('completed', 'out', 30)], undefined, now);
  assert.deepEqual(rep.rows.map((r) => r.id), ['out', 'crit', 'ok']);
});

test('aviso de datos parciales cuando los 500 pedidos no cubren la ventana', () => {
  const many = Array.from({ length: 500 }, () => order('completed', 'a', 1, 10, 2));
  assert.equal(buildInventory([prod('a')], many, { windowDays: 30 }, now).partial, true);
  assert.equal(buildInventory([prod('a')], many.slice(0, 10), { windowDays: 30 }, now).partial, false);
});

test('conteo cíclico: 10 productos A, rota cada día y recorre todos', () => {
  const ps = Array.from({ length: 25 }, (_, i) => prod(String(i).padStart(2, '0')));
  const orders = ps.map((p) => order('completed', p.id, 10));
  const rep = buildInventory(ps, orders, undefined, now);
  const seen = new Set<string>();
  for (let d = 0; d < 5; d++) {
    const list = cycleCountList(rep.rows.filter((r) => r.abc === 'A'), new Date(2026, 11, 1 + d));
    assert.ok(list.length <= 10);
    list.forEach((r) => seen.add(r.id));
  }
  const nA = rep.counts.A;
  assert.ok(nA > 0);
  assert.equal(seen.size, Math.min(nA, 50));
  // Mismo día → misma lista
  assert.deepEqual(cycleCountList(rep.rows, new Date(2026, 11, 3)).map((r) => r.id), cycleCountList(rep.rows, new Date(2026, 11, 3)).map((r) => r.id));
  assert.deepEqual(cycleCountList([], now), []);
});

test('CSV de compra: solo lo que hay que comprar, con comillas y BOM', () => {
  const rep = buildInventory([prod('a', { stock: 3, sku: 'S-1', createdAt: daysAgo(120) }), prod('b', { stock: 9999 })], [order('completed', 'a', 30), order('completed', 'b', 1)], undefined, now);
  const csv = purchaseCsv(rep.rows);
  assert.ok(csv.startsWith('﻿SKU,Producto'));
  assert.equal(csv.trim().split('\n').length, 2);
  assert.ok(csv.includes('S-1,P-a,A,'));
});

// ---- Asistente: piezas puras ----
import {
  buildGeminiRequest, createLimiter, geminiUrl, parseGeminiResponse,
  parseStructuredAssistantReply, resolveAssistantPayload, resolveGeminiModel,
  sanitizeTurns, toGeminiContents,
  MAX_CHARS, MAX_TURNS, DEFAULT_MODEL, MAX_RECOMMENDED_PRODUCTS, MAX_FUNNEL_ACTIONS,
} from '../src/lib/ai/gemini.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import { resolveCollections } from '../src/lib/collections.ts';
import { deepClone } from '../src/lib/clone.ts';

test('asistente: sanitizeTurns limpia, recorta y exige que el último mensaje sea del cliente', () => {
  assert.equal(sanitizeTurns('x'), null);
  assert.equal(sanitizeTurns([]), null);
  assert.equal(sanitizeTurns([{ role: 'assistant', content: 'hola' }]), null);
  assert.equal(sanitizeTurns([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]), null);
  const t = sanitizeTurns([{ role: 'system', content: 'x' }, { role: 'user', content: '  hola\u0000  ' }, null, { role: 'user', content: 'y'.repeat(900) }])!;
  assert.equal(t.length, 2);
  assert.equal(t[0]!.content, 'hola');
  assert.equal(t[1]!.content.length, MAX_CHARS);
  const many = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  many.push({ role: 'user', content: 'último' });
  const cut = sanitizeTurns(many)!;
  assert.ok(cut.length <= MAX_TURNS);
  assert.equal(cut[0]!.role, 'user');
  assert.equal(cut.at(-1)!.content, 'último');
});

test('asistente: la petición a Gemini alterna roles y lleva las instrucciones aparte', () => {
  const req = buildGeminiRequest('SISTEMA', [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }, { role: 'user', content: 'd' }]);
  assert.equal(req.system_instruction.parts[0]!.text, 'SISTEMA');
  assert.deepEqual(req.contents.map((c) => c.role), ['user', 'model', 'user']);
  assert.equal(req.contents[0]!.parts[0]!.text, 'a\nb');
});

test('asistente: lectura de la respuesta, URL del modelo y límite de frecuencia', () => {
  const ok = parseGeminiResponse({ candidates: [{ content: { parts: [{ text: 'Hola ' }, { text: 'mundo' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 } });
  assert.deepEqual([ok.text, ok.tokensIn, ok.tokensOut, ok.empty], ['Hola mundo', 10, 3, false]);
  assert.equal(parseGeminiResponse({ candidates: [{ finishReason: 'SAFETY' }] }).empty, true);
  assert.equal(parseGeminiResponse(null).empty, true);
  assert.ok(geminiUrl('gemini-2.5-flash').endsWith('/models/gemini-2.5-flash:generateContent'));
  assert.ok(geminiUrl('../../evil?x=1').includes(`/models/${DEFAULT_MODEL}:`), 'un nombre raro vuelve al modelo por defecto');
  assert.equal(DEFAULT_MODEL, 'gemini-3.1-flash-lite');
  assert.equal(resolveGeminiModel(), 'gemini-3.1-flash-lite');
  assert.equal(resolveGeminiModel('gemini-3.5-flash-lite'), 'gemini-3.1-flash-lite');
  assert.equal(resolveGeminiModel('3.5-flash-lite'), 'gemini-3.1-flash-lite');
  assert.equal(resolveGeminiModel('gemini-1.5-flash'), 'gemini-3.1-flash-lite');
  assert.equal(resolveGeminiModel('models/gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
  const contents = toGeminiContents([{ role: 'user', content: 'hola' }, { role: 'user', content: 'precio' }, { role: 'assistant', content: '$10' }]);
  assert.deepEqual(contents.map((c) => c.role), ['user', 'model']);
  assert.equal(contents[0]!.parts[0]!.text, 'hola\nprecio');
  const allow = createLimiter(3, 1000);
  assert.deepEqual([allow('a', 0), allow('a', 1), allow('a', 2), allow('a', 3)], [true, true, true, false]);
  assert.equal(allow('b', 3), true);
  assert.equal(allow('a', 1500), true, 'pasada la ventana vuelve a dejar');
});

test('asistente: parseStructuredAssistantReply y resolveAssistantPayload validan tarjetas y enlaces reales', () => {
  const raw = JSON.stringify({
    reply: 'Para tu mamá te recomiendo estas opciones lindas y útiles.',
    productIds: ['vela-soja', 'inexistente', 'taza-ceramica', 'manta-tejida', 'crema-manos', 'jabon-artesanal'],
    actions: [
      { label: 'Ver regalos', kind: 'collection', target: 'ideas-para-regalar' },
      { label: 'Ver Hogar', kind: 'category', target: 'hogar' },
      { label: 'Colección falsa', kind: 'collection', target: 'no-existe' },
      { label: 'Ver ofertas', kind: 'offers' },
      { label: 'Ir al catálogo', kind: 'catalog' },
    ],
  });
  const parsed = parseStructuredAssistantReply(raw);
  assert.equal(parsed.empty, false);
  assert.equal(parsed.productIds.length, 6);

  const demo = demoStorefront('demo');
  const collections = resolveCollections({ collections: demo.collections, products: demo.products, config: { home: demo.config.home } });
  const resolved = resolveAssistantPayload(parsed, {
    products: demo.products,
    categories: demo.categories,
    collections,
    base: '/demo',
  });

  assert.equal(resolved.products.length, MAX_RECOMMENDED_PRODUCTS, 'limita para no saturar');
  assert.deepEqual(resolved.products.map((p) => p.id), ['vela-soja', 'taza-ceramica', 'manta-tejida', 'crema-manos']);
  assert.equal(resolved.actions.length, MAX_FUNNEL_ACTIONS);
  assert.deepEqual(resolved.actions.map((a) => a.href), [
    '/demo/colecciones/ideas-para-regalar',
    '/demo/catalogo/hogar',
    '/demo/catalogo?categoria=offers',
  ]);

  const fallback = parseStructuredAssistantReply('Texto plano sin JSON');
  assert.equal(fallback.text, 'Texto plano sin JSON');
  assert.deepEqual(fallback.productIds, []);
  assert.deepEqual(fallback.actions, []);
});

test('deepClone copia objetos que structuredClone rechaza (como los proxies de Svelte)', () => {
  const proxied = new Proxy({ a: { b: [1, 2] } }, {});
  assert.throws(() => structuredClone(proxied));
  const copy = deepClone(proxied);
  assert.deepEqual(copy, { a: { b: [1, 2] } });
  assert.notEqual(copy.a, proxied.a);
});

test('collection-discovery: excluye los de la colección y prioriza misma categoría, ofertas y stock', () => {
  const demo = demoStorefront('demo');
  const seed = demo.products.find((p) => p.inStock)!;
  const feed = buildRecommendedFeed([seed], demo.products, demo.categories);

  assert.equal(feed.some((p) => p.id === seed.id), false, 'no duplica productos ya vistos');
  assert.equal(feed.length, demo.products.length - 1);

  const synthCats = [
    { id: 'c-parent', slug: 'p', name: 'Padre', parentId: null },
    { id: 'c-child', slug: 'c', name: 'Hija', parentId: 'c-parent' },
    { id: 'c-other', slug: 'o', name: 'Otra', parentId: null },
  ];
  const mk = (id: string, categoryId: string, over: Record<string, unknown> = {}) => ({
    id,
    slug: id,
    name: id,
    price: 10,
    image: { src: '', alt: '' },
    gallery: [],
    categoryId,
    inStock: true,
    ...over,
  });
  const col = [mk('in-col', 'c-child')];
  const all = [
    ...col,
    mk('out-stock', 'c-child', { inStock: false }),
    mk('other-plain', 'c-other'),
    mk('other-sale', 'c-other', { compareAtPrice: 15 }),
    mk('same-cat', 'c-child'),
    mk('parent-cat', 'c-parent'),
  ];
  const ranked = buildRecommendedFeed(col, all, synthCats);
  assert.deepEqual(
    ranked.map((p) => p.id),
    ['same-cat', 'parent-cat', 'other-sale', 'other-plain', 'out-stock'],
  );

  const allIncluded = buildRecommendedFeed(demo.products, demo.products, demo.categories);
  assert.deepEqual(allIncluded, [], 'si la colección ya tiene todo el catálogo devuelve vacío');
});

test('collection-discovery: sliceDiscoveryFeed pagina el scroll infinito y calcula restantes', () => {
  const items = Array.from({ length: 19 }, (_, i) => ({ id: `p${i + 1}` }));
  const first = sliceDiscoveryFeed(items, 8, 8);
  assert.deepEqual([first.shown, first.total, first.remaining, first.hasMore], [8, 19, 11, true]);
  const second = sliceDiscoveryFeed(items, 16, 8);
  assert.deepEqual([second.shown, second.total, second.remaining, second.hasMore], [16, 19, 3, true]);
  const third = sliceDiscoveryFeed(items, 24, 8);
  assert.deepEqual([third.shown, third.total, third.remaining, third.hasMore], [19, 19, 0, false]);
});
