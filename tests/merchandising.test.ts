import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_MERCHANDISING,
  normalizeMerchandising,
  sortCollectionItems,
  sortProductsByStrategyStable,
} from '../src/lib/merchandising.ts';
import { resolveProductBadge } from '../src/lib/product-presentation.ts';
import { resolveCollections } from '../src/lib/collections.ts';
import { partitionSidebarTabs, sanitizeConfig, visibleTabs } from '../src/lib/plans.ts';
import { configFromRows, settingsFromConfig } from '../src/lib/data/db-map.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import type { Product } from '../src/types.ts';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const DAY = 86_400_000;
const daysAgo = (d: number) => new Date(NOW - d * DAY).toISOString();

const makeProduct = (id: string, over: Partial<Product> = {}): Product => ({
  id,
  slug: id,
  name: id,
  price: 20,
  image: { src: `/${id}.webp`, alt: id },
  gallery: [{ src: `/${id}.webp`, alt: id }],
  categoryId: 'cat',
  inStock: true,
  stock: 20,
  soldCount: 0,
  createdAt: daysAgo(90),
  ...over,
});

test('sortProductsByStrategyStable soporta estrategias, fijados al frente, enviados al final y agotados', () => {
  const pool = [
    makeProduct('old-bestseller', { soldCount: 80, stock: 25, price: 30, createdAt: daysAgo(120) }),
    makeProduct('low-stock-hot', { soldCount: 50, stock: 2, price: 15, createdAt: daysAgo(60) }),
    makeProduct('brand-new', { soldCount: 1, stock: 18, price: 25, createdAt: daysAgo(2) }),
    makeProduct('big-offer', { soldCount: 12, stock: 14, price: 10, compareAtPrice: 20, createdAt: daysAgo(45) }),
    makeProduct('out-of-stock', { soldCount: 120, stock: 0, inStock: false, price: 18, createdAt: daysAgo(1) }),
  ];

  // Estante equilibrado: novedades y ofertas suben, agotados al final
  const balanced = sortProductsByStrategyStable(pool, { now: NOW, merchandising: { ...DEFAULT_MERCHANDISING, defaultStrategy: 'balanced' } });
  assert.equal(balanced.at(-1)?.id, 'out-of-stock');
  assert.ok(balanced.findIndex((p) => p.id === 'brand-new') < 3);

  // Más vendidos con poco stock: prioriza popular con stock <= umbral
  const lowFirst = sortProductsByStrategyStable(pool, { now: NOW, strategy: 'low-stock-first', lowStockThreshold: 5 });
  assert.equal(lowFirst[0]?.id, 'low-stock-hot');
  assert.equal(lowFirst.at(-1)?.id, 'out-of-stock');

  // Ofertas primero
  const offersFirst = sortProductsByStrategyStable(pool, { now: NOW, strategy: 'offers-first' });
  assert.equal(offersFirst[0]?.id, 'big-offer');

  // Lo más nuevo primero
  const newFirst = sortProductsByStrategyStable(pool, { now: NOW, strategy: 'new-first' });
  assert.equal(newFirst[0]?.id, 'brand-new');

  // Fijados y enviados al final + desactivar outOfStockToEnd
  const custom = sortProductsByStrategyStable(pool, {
    now: NOW,
    strategy: 'price-asc',
    outOfStockToEnd: false,
    pinnedProductIds: ['old-bestseller'],
    demotedProductIds: ['big-offer'],
  });
  assert.equal(custom[0]?.id, 'old-bestseller');
  assert.equal(custom.at(-1)?.id, 'big-offer');
});

test('sortCollectionItems respeta herencia, regla propia y orden manual con orderedProductIds', () => {
  const items = [
    makeProduct('a', { price: 30, stock: 20, soldCount: 10 }),
    makeProduct('b', { price: 10, stock: 2, soldCount: 35 }),
    makeProduct('c', { price: 20, stock: 12, soldCount: 5 }),
  ];

  // Hereda price-desc global
  const inherited = sortCollectionItems(
    'col-1',
    items,
    undefined,
    { defaultStrategy: 'price-desc' },
    NOW,
  );
  assert.deepEqual(inherited.map((p) => p.id), ['a', 'c', 'b']);

  // Regla propia 'manual' con orderedProductIds
  const manual = sortCollectionItems(
    'col-1',
    items,
    undefined,
    {
      defaultStrategy: 'best-sellers',
      collectionRules: {
        'col-1': {
          strategy: 'manual',
          orderedProductIds: ['c', 'a', 'b'],
          pinnedProductIds: ['b'],
        },
      },
    },
    NOW,
  );
  assert.deepEqual(manual.map((p) => p.id), ['b', 'c', 'a']);
});

test('newDays unifica la etiqueta Nuevo y la colección automática Novedades', () => {
  const store = demoStorefront();
  const recent = store.products.find((p) => p.id === 'vela-soja')!;
  const medium = store.products.find((p) => p.id === 'manta-tejida')!;
  recent.createdAt = daysAgo(5);
  medium.createdAt = daysAgo(18);
  recent.compareAtPrice = undefined;
  medium.compareAtPrice = undefined;
  medium.soldCount = 2;

  const merch10 = normalizeMerchandising({ newDays: 10, bestSellerMinUnits: 25 });
  assert.deepEqual(resolveProductBadge(recent, { now: NOW, merchandising: merch10 }), { kind: 'new', label: 'Nuevo' });
  assert.equal(resolveProductBadge(medium, { now: NOW, merchandising: merch10 }), null);

  const cols10 = resolveCollections({ ...store, config: { ...store.config, merchandising: merch10 } }, new Date(NOW));
  const news10 = cols10.find((c) => c.slug === 'novedades')!;
  assert.ok(news10.items.some((p) => p.id === 'vela-soja'));
  assert.ok(!news10.items.some((p) => p.id === 'manta-tejida'));
});

test('db-map y sanitizeConfig conservan y normalizan merchandising según rol', () => {
  const cfg = demoStorefront().config;
  cfg.merchandising = normalizeMerchandising({
    defaultStrategy: 'low-stock-first',
    newDays: 14,
    bestSellerMinUnits: 10,
    pinnedProductIds: ['vela-soja'],
    collectionRules: {
      basicos: { strategy: 'manual', orderedProductIds: ['camiseta-basica', 'bolso-tela'] },
    },
  });

  const settings = settingsFromConfig(cfg, { premium: true, rawContent: {}, rawTheme: {} });
  const restored = configFromRows({
    slug: cfg.slug,
    tenantName: 'Demo',
    settings,
    rate: null,
    defaults: demoStorefront().config,
  });
  assert.equal(restored.merchandising?.defaultStrategy, 'low-stock-first');
  assert.equal(restored.merchandising?.newDays, 14);
  assert.deepEqual(restored.merchandising?.collectionRules?.basicos?.orderedProductIds, ['camiseta-basica', 'bolso-tela']);

  const prev = demoStorefront().config;
  const outBasic = sanitizeConfig(cfg, prev, { role: 'owner' }, 'basic');
  assert.equal(outBasic.merchandising?.defaultStrategy, 'low-stock-first');
  assert.equal(outBasic.merchandising?.newDays, 14);

  const outStaff = sanitizeConfig(cfg, prev, { role: 'staff' }, 'premium');
  assert.deepEqual(outStaff.merchandising, prev.merchandising);
});

test('partitionSidebarTabs deja fijos Resumen/Productos/Pedidos y agrupa los secundarios', () => {
  const ownerTabs = visibleTabs({ role: 'owner' }, 'basic');
  const nav = partitionSidebarTabs(ownerTabs);
  assert.deepEqual(nav.primary.map((t) => t.id), ['dashboard', 'productos', 'pedidos']);
  assert.deepEqual(nav.groups.map((g) => g.id), ['catalogo', 'gestion']);
  assert.deepEqual(nav.groups[0]?.tabs.map((t) => t.id), ['inventario', 'colecciones', 'apariencia', 'asistente']);
  assert.deepEqual(nav.groups[1]?.tabs.map((t) => t.id), ['equipo', 'ajustes']);

  const staffNav = partitionSidebarTabs(visibleTabs({ role: 'staff' }, 'premium'));
  assert.deepEqual(staffNav.primary.map((t) => t.id), ['productos', 'pedidos']);
  assert.deepEqual(staffNav.groups.map((g) => g.id), ['catalogo']);
  assert.deepEqual(staffNav.groups[0]?.tabs.map((t) => t.id), ['inventario']);
});
