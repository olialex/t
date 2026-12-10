import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAssistantPrompt } from '../src/lib/assistant.ts';
import {
  CHAT_CACHE_TTL_MS,
  adminChatCacheKey,
  adminConfirmSkipKey,
  clearChatCache,
  readChatCache,
  readSkipConfirm,
  storefrontChatCacheKey,
  writeChatCache,
  writeSkipConfirm,
  type CacheStorageLike,
} from '../src/lib/ai/chat-cache.ts';
import {
  buildAdminAssistantPrompt,
  buildExecutionPlan,
  parseAdminAssistantReply,
  reportFileName,
  reportToCsv,
  reportToPdfBytes,
  resolveAdminOperations,
  safeCsvValue,
  sanitizeAdminTurns,
  type AdminReport,
} from '../src/lib/ai/admin-assistant.ts';
import { configFromRows, settingsFromConfig } from '../src/lib/data/db-map.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import { seedState } from '../src/admin/repo-local.ts';

function memStorage(): CacheStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

test('asistente storefront: incluye personalidad opcional y db-map conserva avatar seguro', () => {
  const s = demoStorefront();
  s.config.assistant.personality = 'Eres experta en regalos minimalistas y respondes con calidez elegante.';
  s.config.assistant.avatar = { src: 'https://cdn.ejemplo.com/mia.webp', alt: 'Foto de Mia' };

  const prompt = buildAssistantPrompt(s.config, s.categories, s.products);
  assert.match(prompt, /PERSONALIDAD Y ESTILO PROPIO DEL ASISTENTE: Eres experta en regalos/);

  const row = settingsFromConfig(s.config, { premium: true, rawContent: {}, rawTheme: {} }) as Record<string, unknown>;
  const restored = configFromRows({
    slug: 'demo',
    tenantName: 'Tienda Demo',
    settings: row,
    rate: null,
    defaults: demoStorefront().config,
  });
  assert.equal(restored.assistant.personality, s.config.assistant.personality);
  assert.equal(restored.assistant.avatar?.src, 'https://cdn.ejemplo.com/mia.webp');

  const unsafe = configFromRows({
    slug: 'demo',
    tenantName: 'Tienda Demo',
    settings: {
      content: {
        v: 2,
        assistant: { avatar: { src: 'javascript:alert(1)', alt: 'x' } },
      },
    },
    rate: null,
    defaults: demoStorefront().config,
  });
  assert.equal(unsafe.assistant.avatar, undefined);
});

test('chat-cache: persiste mensajes durante 2 horas, expira al cumplirse y se limpia', () => {
  const st = memStorage();
  const key = storefrontChatCacheKey('demo');
  const t0 = 1_700_000_000_000;
  assert.equal(CHAT_CACHE_TTL_MS, 2 * 60 * 60 * 1000);

  writeChatCache(st, key, [{ role: 'user', content: 'Hola' }], t0);
  assert.equal(readChatCache<{ role: string; content: string }>(st, key, t0 + 60_000).length, 1);
  assert.equal(readChatCache(st, key, t0 + CHAT_CACHE_TTL_MS - 1).length, 1);

  // Al cumplir exactamente 2 horas, expira y limpia el almacenamiento
  assert.deepEqual(readChatCache(st, key, t0 + CHAT_CACHE_TTL_MS), []);
  assert.equal(st.map.has(key), false);

  writeChatCache(st, key, [{ role: 'user', content: 'Otro' }], t0);
  clearChatCache(st, key);
  assert.deepEqual(readChatCache(st, key, t0 + 1000), []);
});

test('admin skip-confirm: persiste preferencia de no volver a preguntar', () => {
  const st = memStorage();
  const k = adminConfirmSkipKey('demo');
  assert.equal(adminChatCacheKey('demo'), 'listo.admin.ai.chat.demo');
  assert.equal(readSkipConfirm(st, k), false);
  writeSkipConfirm(st, k, true);
  assert.equal(readSkipConfirm(st, k), true);
  writeSkipConfirm(st, k, false);
  assert.equal(readSkipConfirm(st, k), false);
});

test('admin-assistant: valida operaciones de stock, oferta, creación y CSV adjunto', () => {
  const seed = seedState(new Date('2026-12-01T12:00:00Z'));
  const first = seed.products[0]!;
  const second = seed.products[1]!;

  const rawJson = JSON.stringify({
    reply: 'Propongo ajustar el stock, aplicar una oferta del 20% y crear un termo nuevo.',
    operations: [
      { type: 'set_stock', productId: first.id, stock: 50 },
      { type: 'apply_offer', productId: second.id, discountPercent: 20, offerEndsAt: '2026-12-31' },
      { type: 'create_product', name: 'Termo Térmico 500ml', price: 24, stock: 12, categoryId: seed.categories[0]!.id },
      { type: 'set_stock', productId: 'id-falso-inexistente', stock: 5 },
    ],
    report: {
      title: 'Resumen de cambios propuestos',
      summaryLines: ['Se actualizan 2 productos y se crea 1 nuevo.'],
      columns: ['Producto', 'Precio'],
      rows: [[first.name, '$18.00'], ['=CMD|calc', '$24.00']],
      suggestedFormats: ['pdf', 'csv'],
    },
  });

  const parsed = parseAdminAssistantReply(rawJson);
  assert.equal(parsed.operations.length, 4);
  assert.ok(parsed.report);

  const resolved = resolveAdminOperations(parsed.operations, {
    products: seed.products,
    categories: seed.categories,
    money: seed.config.money,
  });
  // El ID inexistente se descarta
  assert.equal(resolved.length, 3);
  assert.equal(resolved[0]!.patch?.stock, 50);
  assert.ok(resolved[1]!.patch?.price && resolved[1]!.patch.compareAtPrice && resolved[1]!.patch.compareAtPrice > resolved[1]!.patch.price);
  assert.ok(resolved[1]!.patch?.offerEndsAt);
  assert.equal('badge' in (resolved[1]!.patch ?? {}), false);
  assert.equal(resolved[2]!.fullDraft?.name, 'Termo Térmico 500ml');

  const plan = buildExecutionPlan(resolved, { products: seed.products, categories: seed.categories });
  assert.equal(plan.patches.length, 2);
  assert.equal(plan.saves.length, 1);
});

test('admin-assistant: resumen CSV adjunto, prompt de admin, exportación CSV segura y PDF 1.4 válido', () => {
  const seed = seedState(new Date('2026-12-01T12:00:00Z'));
  const csvText = 'nombre;precio;stock;categoria\nProducto Nuevo IA;19.50;15;Hogar\nCamiseta básica de algodón;20;35;Ropa > Camisetas';
  const prompt = buildAdminAssistantPrompt({
    config: seed.config,
    categories: seed.categories,
    collections: seed.collections,
    products: seed.products,
    orders: seed.orders,
    attachment: { fileName: 'carga.csv', csvText },
    now: new Date('2026-12-01T12:00:00Z'),
  });

  assert.match(prompt, /ARCHIVO ADJUNTO DEL ADMINISTRADOR: "carga\.csv"/);
  assert.match(prompt, /Producto Nuevo IA/);
  assert.match(prompt, /MÉTRICAS ACTUALES DEL NEGOCIO/);

  const turns = sanitizeAdminTurns([
    { role: 'assistant', content: 'ignorar' },
    { role: 'user', content: 'Dame el resumen' },
  ]);
  assert.deepEqual(turns, [{ role: 'user', content: 'Dame el resumen' }]);

  const report: AdminReport = {
    title: 'Inventario Crítico Ñandú',
    subtitle: 'Productos por reponer',
    generatedAt: '2026-12-01',
    summaryLines: ['2 artículos requieren reposición inmediata.'],
    columns: ['Producto', 'Stock', 'Fórmula'],
    rows: [['Camiseta básica', '3', '=1+1'], ['Vela aromática', '0', '+SUM(A1)']],
    suggestedFormats: ['csv', 'pdf'],
  };

  assert.equal(safeCsvValue('=1+1'), "'=1+1");
  const csvOut = reportToCsv(report);
  assert.ok(csvOut.startsWith('\uFEFF'));
  assert.match(csvOut, /'=1\+1/);
  assert.match(csvOut, /'\+SUM\(A1\)/);

  const pdfBytes = reportToPdfBytes(report, 'Tienda Demo');
  const pdfHead = String.fromCharCode(...pdfBytes.slice(0, 8));
  const pdfTail = String.fromCharCode(...pdfBytes.slice(-6));
  assert.equal(pdfHead, '%PDF-1.4');
  assert.equal(pdfTail.trim(), '%%EOF');
  assert.equal(reportFileName(report, 'pdf'), 'inventario-critico-nandu-2026-12-01.pdf');
});

test('server admin-assistant-api: exige sesión/permiso en Supabase y valida demo en modo local', async () => {
  const { handleAdminAssistantRequest } = await import('../src/lib/server/admin-assistant-api.ts');
  const seed = seedState(new Date('2026-12-01T12:00:00Z'));
  const validTenantId = '11111111-1111-4111-8111-111111111111';

  const TOKEN = 'good-token-1234567890abcdef';
  const stubDb = (isOwner: boolean, isSuper = false) => ({
    userFromToken: async (t: string) => (t === TOKEN ? { id: 'u1' } : null),
    isTenantAdmin: async () => isOwner,
    isPlatformAdmin: async () => isSuper,
    loadContext: async () => ({
      config: seed.config,
      categories: seed.categories,
      collections: seed.collections,
      products: seed.products,
      orders: seed.orders,
    }),
  });

  const stubAi = {
    generate: async () => ({
      text: 'Propongo actualizar stock.',
      operations: [{ type: 'set_stock' as const, productId: seed.products[0]!.id, stock: 77 }],
      empty: false,
      tokensIn: 100,
      tokensOut: 50,
    }),
  };

  // Sin token -> 401
  const noAuth = await handleAdminAssistantRequest({
    db: stubDb(true),
    ai: stubAi,
    authorization: null,
    body: { tenantId: validTenantId, messages: [{ role: 'user', content: 'Hola' }] },
    allowRate: () => true,
    clientIp: '127.0.0.1',
  });
  assert.equal(noAuth.status, 401);

  // Empleado sin rol admin -> 403
  const forbidden = await handleAdminAssistantRequest({
    db: stubDb(false, false),
    ai: stubAi,
    authorization: `Bearer ${TOKEN}`,
    body: { tenantId: validTenantId, messages: [{ role: 'user', content: 'Hola' }] },
    allowRate: () => true,
    clientIp: '127.0.0.1',
  });
  assert.equal(forbidden.status, 403);

  // Admin válido -> 200 con cambios resueltos
  const okRes = await handleAdminAssistantRequest({
    db: stubDb(true, false),
    ai: stubAi,
    authorization: `Bearer ${TOKEN}`,
    body: { tenantId: validTenantId, messages: [{ role: 'user', content: 'Cambia stock' }] },
    allowRate: () => true,
    clientIp: '127.0.0.1',
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.ok, true);
  if (okRes.body.ok) {
    assert.equal(okRes.body.changes.length, 1);
    assert.equal(okRes.body.changes[0]!.patch?.stock, 77);
  }

  // Modo local sin Supabase rechaza tenant distinto a demo-tenant
  const badLocal = await handleAdminAssistantRequest({
    db: null,
    ai: stubAi,
    authorization: null,
    body: { tenantId: 'otro-tenant', messages: [{ role: 'user', content: 'Hola' }] },
    allowRate: () => true,
    clientIp: '127.0.0.1',
  });
  assert.equal(badLocal.status, 503);
});

