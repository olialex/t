import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import * as S from '../src/admin/state.ts';
import { createLocalRepo } from '../src/admin/repo-local.ts';
import { RepoError, type AdminRepo } from '../src/admin/repo.ts';

const NOW = new Date(2026, 10, 27, 12);
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

/** Dos "dispositivos" que comparten servidor: lo que uno publica llega al otro (como BroadcastChannel). */
function linkedBuses() {
  const a = new Set<(m: unknown) => void>();
  const b = new Set<(m: unknown) => void>();
  const mk = (mine: typeof a, theirs: typeof a) => ({
    post: (m: unknown) => theirs.forEach((l) => l(m)),
    listen: (cb: (m: unknown) => void) => { mine.add(cb); return () => void mine.delete(cb); },
  });
  return [mk(a, b), mk(b, a)] as const;
}

async function boot(role = 'owner@demo.local', wrap?: (r: AdminRepo) => AdminRepo) {
  let r = createLocalRepo({ storage: mem(), now: () => NOW });
  if (wrap) r = wrap(r);
  S.repo.set(r);
  await S.login(role, 'demo');
  return r;
}

test('estado: login carga todo y deja el panel listo', async () => {
  await boot();
  assert.equal(get(S.session)?.role, 'owner');
  assert.ok(get(S.products).length > 5);
  assert.equal(get(S.tenant)?.plan, 'basic');
  assert.equal(get(S.connection), 'live');
});

test('estado: el cambio de stock se ve al instante (optimista) y se confirma', async () => {
  await boot();
  const p = get(S.products)[0]!;
  await S.patchProducts([{ id: p.id, patch: { stock: 77 } }]);
  assert.equal(get(S.products).find((x) => x.id === p.id)!.stock, 77, 'antes de que llegue al servidor');
  assert.equal(get(S.sync).actions.length, 1, 'esperando en la cola');
  await S.settled();
  const after = get(S.products).find((x) => x.id === p.id)!;
  assert.equal(after.stock, 77);
  assert.ok(after.updatedAt > p.updatedAt);
  assert.equal(get(S.sync).state, 'idle');
  assert.equal(get(S.sync).actions.length, 0, 'la cola quedó vacía');
});

test('estado: sin parpadeos — el valor nuevo nunca vuelve al viejo mientras se guarda', async () => {
  await boot();
  const p = get(S.products)[0]!;
  const seen: (number | null)[] = [];
  const off = S.products.subscribe((l) => seen.push(l.find((x) => x.id === p.id)!.stock));
  seen.length = 0;
  await S.patchProducts([{ id: p.id, patch: { stock: 55 } }]);
  await S.settled();
  off();
  assert.ok(seen.length > 0);
  assert.deepEqual([...new Set(seen)], [55], 'solo vio 55: ni un instante con el valor anterior');
});

test('estado: varios cambios seguidos al mismo producto salen en una sola petición', async () => {
  let calls = 0;
  await boot('owner@demo.local', (r) => ({ ...r, patchProducts: async (u) => { calls += 1; return r.patchProducts(u); } }));
  const p = get(S.products)[0]!;
  for (const stock of [1, 2, 3, 4, 5]) await S.patchProducts([{ id: p.id, patch: { stock } }]);
  assert.equal(get(S.sync).actions.length, 1);
  await S.settled();
  assert.equal(calls, 1);
  assert.equal(get(S.products).find((x) => x.id === p.id)!.stock, 5);
});

test('estado: si el servidor falla, solo esa fila vuelve atrás y se avisa', async () => {
  await boot('owner@demo.local', (r) => ({ ...r, patchProducts: async () => { throw new RepoError('sin permiso', 'forbidden'); } }));
  const [a, b] = get(S.products);
  await S.patchProducts([{ id: a!.id, patch: { stock: 5 } }]);
  assert.equal(get(S.products).find((x) => x.id === a!.id)!.stock, 5, 'se ve el cambio mientras se envía');
  await S.settled();
  assert.equal(get(S.products).find((x) => x.id === a!.id)!.stock, a!.stock);
  assert.equal(get(S.products).find((x) => x.id === b!.id)!.stock, b!.stock);
  assert.ok(get(S.notices).some((n) => n.kind === 'error' && /sin permiso/.test(n.text)));
  assert.equal(get(S.sync).actions.length, 0, 'lo rechazado sale de la cola');
});

test('estado: sin internet el cambio se queda visible y se envía al volver', async () => {
  let down = true;
  S.notices.set([]);
  await boot('owner@demo.local', (r) => ({ ...r, patchProducts: async (u) => { if (down) throw new RepoError('sin red', 'network'); return r.patchProducts(u); } }));
  const p = get(S.products)[0]!;
  await S.patchProducts([{ id: p.id, patch: { stock: 9 } }]);
  await S.settled();
  assert.equal(get(S.products).find((x) => x.id === p.id)!.stock, 9, 'el cambio sigue en pantalla');
  assert.equal(get(S.sync).state, 'retrying');
  assert.equal(get(S.sync).actions.length, 1);
  assert.equal(get(S.notices).filter((n) => n.kind === 'error').length, 0, 'no se molesta al usuario por un corte temporal');
  down = false;
  await S.settled(true);
  assert.equal(get(S.sync).actions.length, 0);
  assert.equal(get(S.products).find((x) => x.id === p.id)!.stock, 9);
  await S.logout();
});

test('estado: quitar el precio anterior con undefined', async () => {
  await boot();
  const p = get(S.products).find((x) => x.compareAtPrice !== undefined)!;
  await S.patchProducts([{ id: p.id, patch: { compareAtPrice: undefined } }]);
  assert.equal('compareAtPrice' in get(S.products).find((x) => x.id === p.id)!, false);
});

test('estado: pedido nuevo en vivo avisa pero NO mueve la lista hasta la siguiente acción', async () => {
  const r = await boot();
  const before = get(S.orders).length;
  S.unseenOrders.set(0);
  await r.demo!.simulateOrder();
  assert.equal(get(S.orders).length, before, 'la lista no cambia sola');
  assert.equal(get(S.unseenOrders), 1, 'pero el contador sí avisa');
  assert.equal(get(S.heldCount), 1);
  S.applyHeld(); // = "Actualizar"
  assert.equal(get(S.orders).length, before + 1);
  assert.equal(get(S.heldCount), 0);
  const id = get(S.orders)[0]!.id;
  await S.setOrderStatus(id, 'confirmed');
  assert.equal(get(S.orders).find((o) => o.id === id)!.status, 'confirmed', 'se ve al instante');
  await S.settled();
  assert.equal(get(S.orders).find((o) => o.id === id)!.status, 'confirmed');
  assert.equal(get(S.unseenOrders), 1, 'cambiar estado no cuenta como pedido nuevo');
  assert.equal(get(S.heldCount), 0, 'el eco de mi propio cambio no es una novedad');
});

test('estado: un cambio hecho desde otro dispositivo espera y se aplica con mi siguiente acción', async () => {
  const bus = new Map<string, string>();
  const storage = { getItem: (k: string) => bus.get(k) ?? null, setItem: (k: string, v: string) => void bus.set(k, v) };
  const [busA, busB] = linkedBuses();
  const mine = createLocalRepo({ storage, now: () => NOW, bus: busA });
  S.repo.set(mine);
  await S.login('owner@demo.local', 'demo');
  const [a, b] = get(S.products);
  // "Otro dispositivo" cambia el precio de A en el mismo servidor (mismo almacenamiento).
  const other = createLocalRepo({ storage, now: () => new Date(NOW.getTime() + 60_000), bus: busB });
  await other.signIn('owner@demo.local', 'demo');
  await other.patchProducts([{ id: a!.id, patch: { price: 999 } }]);
  assert.notEqual(get(S.products).find((x) => x.id === a!.id)!.price, 999, 'mi pantalla no reacciona sola');
  await S.patchProducts([{ id: b!.id, patch: { stock: 1 } }]); // mi acción
  assert.equal(get(S.products).find((x) => x.id === a!.id)!.price, 999, 'ahora sí se mezcla');
  assert.equal(get(S.products).find((x) => x.id === b!.id)!.stock, 1, 'y mi cambio se conserva');
  await S.settled();
});

test('estado: producto nuevo y borrado', async () => {
  await boot();
  const n = get(S.products).length;
  const saved = await S.saveProduct({ name: 'Vela', price: 4, categoryId: get(S.categories)[0]!.id, stock: 3, active: true, images: [], options: [], specs: [] });
  assert.ok(saved);
  assert.equal(get(S.products).length, n + 1, 'aparece al instante, con su enlace');
  assert.equal(saved!.slug, 'vela');
  await S.settled();
  assert.equal(get(S.products).length, n + 1);
  assert.equal(get(S.products).find((p) => p.id === saved!.id)!.slug, 'vela', 'el servidor confirma el mismo id y enlace');
  await S.deleteProducts([saved!.id]);
  assert.equal(get(S.products).length, n);
  await S.settled();
  assert.equal(get(S.products).length, n);
});

test('estado: crear y borrar antes de enviar no toca el servidor', async () => {
  let saves = 0;
  await boot('owner@demo.local', (r) => ({ ...r, saveProduct: async (d, o) => { saves += 1; return r.saveProduct(d, o); } }));
  const saved = await S.saveProduct({ name: 'Efímero', price: 1, categoryId: get(S.categories)[0]!.id, stock: null, active: true, images: [], options: [], specs: [] });
  await S.deleteProducts([saved!.id]);
  assert.equal(get(S.sync).actions.length, 0);
  await S.settled();
  assert.equal(saves, 0);
});

test('estado: plan básico no guarda cambios premium aunque se intenten', async () => {
  await boot();
  const c = structuredClone(get(S.config)!);
  const wasAssistantEnabled = c.assistant.enabled;
  c.name = 'Mi marca';
  c.theme.radius = 0;
  c.assistant.enabled = !wasAssistantEnabled;
  const saved = await S.saveConfig(c);
  assert.equal(saved!.name, 'Mi marca');
  assert.notEqual(saved!.theme.radius, 0);
  assert.equal(saved!.assistant.enabled, wasAssistantEnabled);
});

test('estado: el empleado (staff) no puede cambiar la configuración', async () => {
  await boot('staff@demo.local');
  const before = structuredClone(get(S.config)!);
  const c = structuredClone(before);
  c.name = 'Hackeado';
  const saved = await S.saveConfig(c);
  assert.equal(saved!.name, before.name);
  assert.equal(get(S.allowed)('products_edit'), false);
  assert.equal(get(S.allowed)('products'), true);
});

test('estado: salir limpia los datos', async () => {
  await boot();
  await S.logout();
  assert.equal(get(S.session), null);
  assert.equal(get(S.products).length, 0);
});
