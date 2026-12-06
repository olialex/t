import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregateSoldCounts,
  attachSoldCounts,
  soldCountOf,
  sortByBestSelling,
} from '../src/lib/best-sellers.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import {
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  filterProducts,
  filtersFromParams,
} from '../src/lib/filters.ts';
import { resolveCollections } from '../src/lib/collections.ts';

test('aggregateSoldCounts suma solo pedidos confirmados, pagados o completados e ignora cancelados/pendientes', () => {
  const counts = aggregateSoldCounts([
    { status: 'confirmed', items: [{ productId: 'a', quantity: 2 }, { productId: 'b', quantity: 1 }] },
    { status: 'paid', items: [{ productId: 'a', quantity: 3 }] },
    { status: 'completed', items: [{ productId: 'c', quantity: 4 }] },
    { status: 'cancelled', items: [{ productId: 'a', quantity: 50 }, { productId: 'd', quantity: 9 }] },
    { status: 'pending', items: [{ productId: 'b', quantity: 20 }] },
    { status: 'completed', items: [{ productId: '', quantity: 5 }, { productId: 'e', quantity: -2 }, { productId: 'e', quantity: 0 }] },
  ]);

  assert.equal(counts.get('a'), 5);
  assert.equal(counts.get('b'), 1);
  assert.equal(counts.get('c'), 4);
  assert.equal(counts.get('d'), undefined);
  assert.equal(counts.get('e'), undefined);
});

test('sortByBestSelling ordena de más vendidos a menos vendidos y mantiene el orden en empates', () => {
  const items = [
    { id: 'cero', soldCount: undefined },
    { id: 'poco', soldCount: 3 },
    { id: 'top', soldCount: 25 },
    { id: 'empate-1', soldCount: 10 },
    { id: 'empate-2', soldCount: 10 },
    { id: 'negativo', soldCount: -4 },
  ];

  const sorted = sortByBestSelling(items);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['top', 'empate-1', 'empate-2', 'poco', 'cero', 'negativo'],
  );
  assert.equal(soldCountOf({ soldCount: -4 }), 0);
});

test('attachSoldCounts asigna ventas agregadas a los productos y sortByBestSelling los reordena', () => {
  const { products } = demoStorefront();
  const base = products.slice(0, 3).map((p) => ({ ...p, soldCount: undefined }));
  const counts = new Map<string, number>([
    [base[2]!.id, 40],
    [base[0]!.id, 12],
  ]);

  const enriched = sortByBestSelling(attachSoldCounts(base, counts));
  assert.equal(enriched[0]!.id, base[2]!.id);
  assert.equal(enriched[0]!.soldCount, 40);
  assert.equal(enriched[1]!.id, base[0]!.id);
  assert.equal(enriched[1]!.soldCount, 12);
  assert.equal(enriched[2]!.id, base[1]!.id);
  assert.equal(enriched[2]!.soldCount, 0);
});

test('el catálogo por defecto y demoStorefront ordenan productos de más vendidos a menos vendidos', () => {
  assert.equal(SORT_OPTIONS[0]?.id, 'featured');
  assert.equal(SORT_OPTIONS[0]?.label, 'Más vendidos');

  const store = demoStorefront();
  for (let i = 1; i < store.products.length; i += 1) {
    assert.ok(
      (store.products[i - 1]!.soldCount ?? 0) >= (store.products[i]!.soldCount ?? 0),
      `El producto ${store.products[i - 1]!.id} debe tener >= ventas que ${store.products[i]!.id}`,
    );
  }
  assert.equal(store.products[0]!.id, 'camiseta-basica');

  const shuffled = [...store.products].reverse();
  const filtered = filterProducts(shuffled, store.categories, DEFAULT_FILTERS);
  assert.deepEqual(
    filtered.map((p) => p.id),
    store.products.map((p) => p.id),
  );

  // Colección automática de Ofertas también conserva el orden de más vendidos a menos vendidos
  const offers = resolveCollections(store).find((c) => c.slug === 'ofertas')!;
  for (let i = 1; i < offers.items.length; i += 1) {
    assert.ok((offers.items[i - 1]!.soldCount ?? 0) >= (offers.items[i]!.soldCount ?? 0));
  }

  // Alias de URL para orden por más vendidos
  assert.equal(filtersFromParams(new URLSearchParams('orden=best-selling'), store.categories).sort, 'featured');
  assert.equal(filtersFromParams(new URLSearchParams('orden=mas-vendidos'), store.categories).sort, 'featured');
});
