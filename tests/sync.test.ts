import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Outbox, describeSync, type QueuedAction } from '../src/lib/sync/outbox.ts';
import { isRedundant, stableJson } from '../src/lib/sync/held.ts';
import { mergePanel, overlayProducts, overlayOrders, overlayConfig, applyPatch } from '../src/admin/sync-actions.ts';
import type { AdminProduct, Order } from '../src/admin/types.ts';

/** Reloj y temporizadores falsos: las pruebas no esperan de verdad. */
function clock() {
  let t = 1_000;
  const timers: { at: number; fn: () => void; live: boolean }[] = [];
  return {
    now: () => t,
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, live: true }; timers.push(x); return () => { x.live = false; }; },
    advance(ms: number) { t += ms; for (const x of timers) if (x.live && x.at <= t) { x.live = false; x.fn(); } },
    liveTimers: () => timers.filter((x) => x.live).length,
  };
}
const mem = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const tick = () => new Promise((r) => setImmediate(r));

test('outbox: envía en orden por key y en paralelo entre keys distintas', async () => {
  const c = clock();
  const log: string[] = [];
  const box = new Outbox({ ...c, run: async (a) => { log.push(`ini:${a.payload}`); await tick(); log.push(`fin:${a.payload}`); } });
  box.enqueue({ kind: 'x', key: 'a', payload: 'a1' });
  box.enqueue({ kind: 'x', key: 'a', payload: 'a2' });
  box.enqueue({ kind: 'x', key: 'b', payload: 'b1' });
  await box.flush();
  assert.deepEqual(log, ['ini:a1', 'ini:b1', 'fin:a1', 'fin:b1', 'ini:a2', 'fin:a2']);
  assert.equal(box.pending.length, 0);
});

test('outbox: junta cambios seguidos (merge) y los anula si se cancelan', async () => {
  const c = clock();
  const sent: unknown[] = [];
  const box = new Outbox({
    ...c,
    run: async (a) => void sent.push(a.payload),
    merge: (p, n) => (n.kind === 'del' ? (p.kind === 'new' ? null : n) : n.kind === 'set' ? { ...p, payload: n.payload } : undefined),
  });
  box.enqueue({ kind: 'set', key: 'k', payload: 1 });
  box.enqueue({ kind: 'set', key: 'k', payload: 2 });
  box.enqueue({ kind: 'set', key: 'k', payload: 3 });
  assert.equal(box.pending.length, 1);
  box.enqueue({ kind: 'new', key: 'z', payload: 'z' });
  box.enqueue({ kind: 'del', key: 'z', payload: 'z' });
  assert.equal(box.pending.length, 1, 'crear + borrar = nada');
  await box.flush();
  assert.deepEqual(sent, [3]);
});

test('outbox: no funde con una acción que ya está viajando', async () => {
  const c = clock();
  const sent: unknown[] = [];
  let release!: () => void;
  const box = new Outbox({
    ...c,
    run: async (a) => { sent.push(a.payload); if (a.payload === 1) await new Promise<void>((r) => (release = r)); },
    merge: (p, n) => ({ ...p, payload: n.payload }),
  });
  box.enqueue({ kind: 's', key: 'k', payload: 1 });
  const done = box.flush();
  await tick();
  box.enqueue({ kind: 's', key: 'k', payload: 2 }); // el 1 ya viaja: el 2 va aparte
  assert.equal(box.pending.length, 2);
  release();
  await done;
  await box.flush();
  assert.deepEqual(sent, [1, 2]);
});

test('outbox: el debounce espera y luego envía solo', async () => {
  const c = clock();
  const sent: unknown[] = [];
  const box = new Outbox({ ...c, run: async (a) => void sent.push(a.payload), debounceMs: 300 });
  box.enqueue({ kind: 'x', key: 'k', payload: 1 });
  c.advance(299);
  await tick();
  assert.equal(sent.length, 0);
  c.advance(2);
  await tick(); await tick();
  assert.deepEqual(sent, [1]);
});

test('outbox: error temporal -> reintenta con espera creciente; error definitivo -> descarta y avisa', async () => {
  const c = clock();
  let fail = 2;
  const dropped: string[] = [];
  const box = new Outbox({
    ...c,
    backoff: [1000, 2000],
    run: async (a) => {
      if (a.key === 'bad') throw new Error('prohibido');
      if (fail-- > 0) throw new Error('sin red');
    },
    classify: (e) => ((e as Error).message === 'sin red' ? 'retry' : 'drop'),
    onDrop: (a) => dropped.push(a.key),
  });
  box.enqueue({ kind: 'x', key: 'ok', payload: 1 });
  box.enqueue({ kind: 'x', key: 'bad', payload: 1 });
  await box.flush();
  assert.deepEqual(dropped, ['bad']);
  assert.equal(box.snapshot().state, 'retrying');
  assert.equal(box.pending[0]!.tries, 1);
  assert.ok(c.liveTimers() >= 1, 'hay un reintento programado');
  c.advance(999); await tick();
  assert.equal(box.pending[0]!.tries, 1, 'aún no toca');
  c.advance(2); await tick(); await tick();
  assert.equal(box.pending[0]!.tries, 2, 'segundo fallo');
  c.advance(2001); await tick(); await tick();
  assert.equal(box.pending.length, 0, 'al tercer intento sale');
  assert.equal(box.snapshot().state, 'idle');
});

test('outbox: sin conexión se pausa y al volver envía todo', async () => {
  const c = clock();
  const sent: unknown[] = [];
  const box = new Outbox({ ...c, run: async (a) => void sent.push(a.payload) });
  box.setOnline(false);
  box.enqueue({ kind: 'x', key: 'a', payload: 1 });
  box.enqueue({ kind: 'x', key: 'b', payload: 2 });
  await box.flush();
  assert.equal(sent.length, 0);
  assert.equal(box.snapshot().state, 'offline');
  assert.equal(describeSync(box.snapshot()), 'Sin conexión · 2 sin guardar');
  box.setOnline(true);
  c.advance(1); await tick(); await tick();
  assert.deepEqual(sent.sort(), [1, 2]);
  assert.equal(describeSync(box.snapshot()), 'Todo guardado');
});

test('outbox: lo pendiente sobrevive a recargar la página', async () => {
  const c = clock();
  const storage = mem();
  const a = new Outbox({ ...c, storage, storageKey: 'q', run: async () => { throw new Error('x'); }, classify: () => 'retry' });
  a.enqueue({ kind: 'x', key: 'k', payload: { n: 1 } });
  await a.flush();
  a.dispose();
  const sent: unknown[] = [];
  const b = new Outbox({ ...c, storage, storageKey: 'q', run: async (x) => void sent.push(x.payload) });
  assert.equal(b.pending.length, 1);
  assert.equal(b.pending[0]!.tries, 0);
  await b.flush();
  assert.deepEqual(sent, [{ n: 1 }]);
  assert.equal(storage.m.has('q'), false, 'al vaciarse se borra lo guardado');
});

test('outbox: contenido guardado dañado no rompe nada', () => {
  const storage = mem();
  storage.m.set('q', '{no es json');
  assert.equal(new Outbox({ run: async () => {}, storage, storageKey: 'q' }).pending.length, 0);
  storage.m.set('q', JSON.stringify([{ foo: 1 }, 5, null]));
  assert.equal(new Outbox({ run: async () => {}, storage, storageKey: 'q' }).pending.length, 0);
});

test('outbox: subscribe emite al instante y en cada cambio', async () => {
  const c = clock();
  const box = new Outbox({ ...c, run: async () => {} });
  const states: string[] = [];
  const off = box.subscribe((s) => states.push(`${s.state}:${s.actions.length}`));
  box.enqueue({ kind: 'x', key: 'k', payload: 1 });
  await box.flush();
  off();
  assert.equal(states[0], 'idle:0');
  assert.ok(states.includes('saving:1'));
  assert.equal(states.at(-1), 'idle:0');
});

// ---------- Overlay ----------

const P = (id: string, extra: Partial<AdminProduct> = {}): AdminProduct => ({
  id, name: id, slug: id, price: 10, categoryId: 'c', stock: 5, active: true, images: [], options: [], specs: [], position: 1,
  updatedAt: '2026-01-01T00:00:00.000Z', ...extra,
});
const act = (kind: string, key: string, payload: unknown, at = 5_000): QueuedAction => ({ id: `${kind}${key}${at}`, kind, key, payload, at, tries: 0 });

test('overlay: parche, quitar valor y orden estable', () => {
  const base = [P('a', { compareAtPrice: 20 }), P('b')];
  const out = overlayProducts(base, [act('product.patch', 'product:a', { id: 'a', patch: { stock: 1, compareAtPrice: undefined } })]);
  assert.equal(out[0]!.stock, 1);
  assert.equal('compareAtPrice' in out[0]!, false);
  assert.equal(out[1], base[1], 'las filas sin cambios conservan su referencia (no se redibujan)');
  assert.deepEqual(out.map((p) => p.id), ['a', 'b']);
  assert.deepEqual(overlayProducts(base, [act('product.patch', 'product:a', { id: 'a', patch: { stock: 1 } })]), overlayProducts(base, [act('product.patch', 'product:a', { id: 'a', patch: { stock: 1 } })]));
});

test('overlay: crear, editar con cambio de enlace y borrar', () => {
  const draft = { id: 'n', slug: 'nuevo', name: 'Nuevo', price: 3, categoryId: 'c', stock: null, active: true, images: [], options: [], specs: [] };
  const created = overlayProducts([P('a')], [act('product.save', 'product:n', { draft, create: true, position: 7 })]);
  assert.equal(created.length, 2);
  assert.equal(created[1]!.slug, 'nuevo');
  assert.equal(created[1]!.position, 7);
  const edited = overlayProducts([P('a')], [act('product.save', 'product:a', { draft: { ...draft, id: 'a', slug: 'a-2', name: 'A2' }, create: false })]);
  assert.equal(edited[0]!.name, 'A2');
  assert.equal(edited[0]!.slug, 'a-2');
  assert.deepEqual(edited[0]!.previousSlugs, ['a']);
  assert.equal(overlayProducts([P('a')], [act('product.delete', 'product:n', { id: 'n' })]).length, 1, 'borrar algo que no está en la base no cambia nada');
  assert.equal(overlayProducts([P('a')], [act('product.delete', 'product:a', { id: 'a' })]).length, 0);
});

test('overlay: pedidos y configuración', () => {
  const o = { id: 'o1', status: 'pending' } as Order;
  assert.equal(overlayOrders([o], [act('order.status', 'order:o1', { id: 'o1', status: 'confirmed' })])[0]!.status, 'confirmed');
  assert.equal(overlayConfig(null, []), null);
  const cfg = { name: 'X' } as any;
  assert.equal(overlayConfig({ name: 'Y' } as any, [act('config.save', 'config', cfg)]), cfg);
});

test('merge del panel: parches se suman; guardar reemplaza parches; borrar anula la creación', () => {
  const patch = (p: object, at = 1) => act('product.patch', 'product:a', { id: 'a', patch: p }, at);
  const m1 = mergePanel(patch({ stock: 1 }), patch({ price: 2 }, 2)) as QueuedAction;
  assert.deepEqual(m1.payload.patch, { stock: 1, price: 2 });
  const draft = { id: 'a', slug: 'a', name: 'A', price: 1, categoryId: 'c', stock: 1, active: true, images: [], options: [], specs: [] };
  const save = (create: boolean) => act('product.save', 'product:a', { draft, create });
  const m2 = mergePanel(save(true), patch({ stock: 9 })) as QueuedAction;
  assert.equal(m2.payload.draft.stock, 9);
  assert.equal(m2.payload.create, true);
  const m3 = mergePanel(patch({ stock: 1 }), save(false)) as QueuedAction;
  assert.equal(m3.kind, 'product.save');
  assert.equal(mergePanel(save(true), act('product.delete', 'product:a', { id: 'a' })), null);
  assert.equal((mergePanel(save(false), act('product.delete', 'product:a', { id: 'a' })) as QueuedAction).kind, 'product.delete');
  assert.equal(mergePanel(patch({}), act('order.status', 'order:z', {})), undefined);
  assert.deepEqual(applyPatch({ a: 1, b: 2 } as any, { a: undefined }), { b: 2 });
});

// ---------- Avisos retenidos ----------

test('held: el eco de mis cambios no cuenta como novedad; lo de otros sí', () => {
  const base = { products: [P('a', { updatedAt: '2026-01-02T00:00:00.000Z' })], orders: [], config: { a: 1, b: 2 } as any };
  assert.equal(isRedundant({ t: 'product', e: { type: 'upsert', row: P('a', { updatedAt: '2026-01-02T00:00:00.000Z' }) } }, base), true);
  assert.equal(isRedundant({ t: 'product', e: { type: 'upsert', row: P('a', { updatedAt: '2026-01-03T00:00:00.000Z' }) } }, base), false);
  assert.equal(isRedundant({ t: 'product', e: { type: 'upsert', row: P('nuevo') } }, base), false);
  assert.equal(isRedundant({ t: 'product', e: { type: 'delete', id: 'zzz' } }, base), true);
  assert.equal(isRedundant({ t: 'product', e: { type: 'delete', id: 'a' } }, base), false);
  assert.equal(isRedundant({ t: 'config', c: { b: 2, a: 1 } as any }, base), true, 'mismo contenido con otro orden de claves');
  assert.equal(isRedundant({ t: 'config', c: { a: 1, b: 3 } as any }, base), false);
  assert.equal(stableJson({ b: 1, a: { d: 1, c: 2 } }), stableJson({ a: { c: 2, d: 1 }, b: 1 }));
});
