import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { applyTenantPatch, filterTenants, slugFromName, tenantCounts, validateNewTenant } from '../src/lib/super.ts';
import { DbConflict, bearerToken, handleSuperAction, tempPassword, type SuperDb } from '../src/lib/server/tenants-api.ts';
import { createSuperLocalRepo, seedSuper } from '../src/admin/super/repo-local.ts';
import * as S from '../src/admin/super/state.ts';
import { RepoError } from '../src/admin/repo.ts';
import type { SuperRepo } from '../src/admin/super/types.ts';

const NOW = new Date(2026, 10, 30, 12);
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

// ---------- Reglas puras ----------

test('super: nombre -> dirección válida', () => {
  assert.equal(slugFromName('Café Aroma & Más'), 'cafe-aroma-mas');
  assert.equal(slugFromName('  ¡¡Hola!!  '), 'hola');
  assert.ok(slugFromName('a'.repeat(80)).length <= 40);
});

test('super: validar tienda nueva (reservados, correo, plan)', () => {
  const ok = validateNewTenant({ name: ' Café  Sol ', slug: 'Cafe-Sol', plan: 'pro', aiPlan: 'basic', ownerEmail: ' DUENO@Correo.com ' });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.clean, { name: 'Café Sol', slug: 'cafe-sol', plan: 'pro', aiPlan: 'basic', ownerEmail: 'dueno@correo.com' });
  for (const slug of ['admin', 'api', 'robots', 'panel', 'plataforma', 'www', 'ab', '-x', 'x-', 'a b', '', 'Ñandú']) {
    assert.ok(validateNewTenant({ name: 'X1', slug, plan: 'basic', ownerEmail: 'a@b.co' }).errors.slug, `slug ${slug}`);
  }
  assert.equal(validateNewTenant({ name: 'X1', slug: 'okay', plan: 'basic', ownerEmail: 'a@b.co' }).clean!.aiPlan, 'off', 'sin asistente por defecto');
  const bad = validateNewTenant({ name: '', slug: 'okay', plan: 'gold', ownerEmail: 'no-es-correo' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['name', 'ownerEmail', 'plan']);
  assert.equal(bad.clean, null);
});

test('super: filtros, búsqueda sin tildes y conteos', () => {
  const list = seedSuper(NOW).tenants;
  assert.equal(filterTenants(list, 'cafe', 'all').length, 1);
  assert.equal(filterTenants(list, 'LUNA', 'all')[0]!.slug, 'boutique-luna');
  assert.equal(filterTenants(list, '', 'suspended').length, 1);
  assert.equal(filterTenants(list, '@correo.test', 'paid').length, 2);
  assert.equal(filterTenants(list, '', 'archived')[0]!.slug, 'vieja-tienda');
  const c = tenantCounts(list);
  assert.deepEqual([c.all, c.active, c.suspended, c.archived, c.basic, c.paid], [6, 4, 1, 1, 4, 2]);
});

test('super: reactivar borra el motivo; suspender lo guarda', () => {
  const t = seedSuper(NOW).tenants.find((x) => x.status === 'suspended')!;
  assert.ok(t.suspendedReason);
  const back = applyTenantPatch(t, { status: 'active' });
  assert.equal('suspendedReason' in back, false);
  const again = applyTenantPatch(back, { status: 'suspended', suspendedReason: 'Pago' }, '2026-01-01T00:00:00.000Z');
  assert.equal(again.suspendedReason, 'Pago');
  assert.equal(again.updatedAt, '2026-01-01T00:00:00.000Z');
});

// ---------- API del servidor ----------

function fakeDb(over: Partial<SuperDb> = {}) {
  const calls: string[] = [];
  const db: SuperDb = {
    userFromToken: async (t) => (t.startsWith('good') ? { id: 'u1', email: 'root@x.co' } : null),
    isPlatformAdmin: async (id) => id === 'u1',
    slugTaken: async (s) => s === 'ocupada',
    insertTenant: async (t) => { calls.push(`insert:${t.slug}`); return { id: 'tid-1', createdAt: '2026-11-30T00:00:00.000Z' }; },
    deleteTenant: async (id) => void calls.push(`deleteTenant:${id}`),
    findUserIdByEmail: async (e) => (e === 'existe@x.co' ? 'u-old' : null),
    createUser: async (e, p) => { calls.push(`createUser:${e}:${p}`); return 'u-new'; },
    deleteUser: async (id) => void calls.push(`deleteUser:${id}`),
    addOwner: async (t, u) => void calls.push(`owner:${t}:${u}`),
    findOwner: async (t) => (t === '11111111-1111-1111-1111-111111111111' ? { id: 'u-own', email: 'own@x.co', slug: 'tienda' } : null),
    setPassword: async (u, p) => void calls.push(`pass:${u}:${p}`),
    audit: async (e) => void calls.push(`audit:${e.action}`),
    ...over,
  };
  return { db, calls };
}
const TOKEN = 'Bearer good-token-0123456789abcdef';
const body = { action: 'create', name: 'Mi Tienda', slug: 'mi-tienda', plan: 'basic', aiPlan: 'off', ownerEmail: 'nuevo@x.co' };

test('api: sin token 401, token falso 401, no superadmin 403', async () => {
  const { db, calls } = fakeDb();
  assert.equal((await handleSuperAction(db, null, body)).status, 401);
  assert.equal((await handleSuperAction(db, 'Bearer bad-token-0123456789abcdefgh', body)).status, 401);
  const notAdmin = fakeDb({ isPlatformAdmin: async () => false });
  assert.equal((await handleSuperAction(notAdmin.db, TOKEN, body)).status, 403);
  assert.deepEqual(calls.concat(notAdmin.calls), [], 'nada se tocó sin permiso');
});

test('api: crear tienda con dueño nuevo (contraseña temporal) y auditoría', async () => {
  const { db, calls } = fakeDb();
  const r = await handleSuperAction(db, TOKEN, body, () => 'Temp1234abcd');
  assert.equal(r.status, 200);
  const b = r.body as any;
  assert.equal(b.tenant.slug, 'mi-tienda');
  assert.equal(b.tenant.status, 'active');
  assert.deepEqual(b.owner, { email: 'nuevo@x.co', existing: false, password: 'Temp1234abcd' });
  assert.deepEqual(calls, ['insert:mi-tienda', 'createUser:nuevo@x.co:Temp1234abcd', 'owner:tid-1:u-new', 'audit:tenant.create']);
});

test('api: dueño que ya existe se enlaza sin contraseña nueva', async () => {
  const { db, calls } = fakeDb();
  const r = await handleSuperAction(db, TOKEN, { ...body, ownerEmail: 'existe@x.co' });
  assert.deepEqual((r.body as any).owner, { email: 'existe@x.co', existing: true });
  assert.ok(!calls.some((c) => c.startsWith('createUser')));
});

test('api: dirección ocupada o datos inválidos no crean nada', async () => {
  const { db, calls } = fakeDb();
  const taken = await handleSuperAction(db, TOKEN, { ...body, slug: 'ocupada' });
  assert.equal(taken.status, 409);
  assert.equal((taken.body as any).field, 'slug');
  const bad = await handleSuperAction(db, TOKEN, { ...body, ownerEmail: 'x' });
  assert.equal(bad.status, 422);
  const race = await handleSuperAction(fakeDb({ insertTenant: async () => { throw new DbConflict('dup'); } }).db, TOKEN, body);
  assert.equal(race.status, 409, 'choque de clave única en el insert (dos personas a la vez)');
  assert.deepEqual(calls, []);
  assert.equal((await handleSuperAction(db, TOKEN, { action: 'borrar-todo' })).status, 422);
});

test('api: si falla crear el dueño se deshace la tienda y el usuario nuevo', async () => {
  const { db, calls } = fakeDb({ addOwner: async () => { throw new Error('boom'); } });
  const r = await handleSuperAction(db, TOKEN, body, () => 'Temp1234abcd');
  assert.equal(r.status, 502);
  assert.deepEqual(calls.filter((c) => /delete/.test(c)), ['deleteTenant:tid-1', 'deleteUser:u-new']);
  assert.ok(!calls.includes('audit:tenant.create'));
});

test('api: restablecer contraseña del dueño', async () => {
  const { db, calls } = fakeDb();
  const ok = await handleSuperAction(db, TOKEN, { action: 'reset-password', tenantId: '11111111-1111-1111-1111-111111111111' }, () => 'Nueva1234abc');
  assert.deepEqual((ok.body as any).owner, { email: 'own@x.co', password: 'Nueva1234abc' });
  assert.deepEqual(calls, ['pass:u-own:Nueva1234abc', 'audit:tenant.password']);
  assert.equal((await handleSuperAction(db, TOKEN, { action: 'reset-password', tenantId: '22222222-2222-2222-2222-222222222222' })).status, 404);
  assert.equal((await handleSuperAction(db, TOKEN, { action: 'reset-password', tenantId: "x'; drop table" })).status, 422);
});

test('api: token Bearer y contraseña temporal', () => {
  assert.equal(bearerToken('Bearer abcdefghijklmnopqrstuv'), 'abcdefghijklmnopqrstuv');
  assert.equal(bearerToken('Basic abcdefghijklmnopqrstuv'), null);
  assert.equal(bearerToken('Bearer corto'), null);
  assert.equal(bearerToken(null), null);
  const set = new Set(Array.from({ length: 200 }, () => tempPassword()));
  assert.equal(set.size, 200);
  for (const p of set) assert.match(p, /^[abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$/);
  // Bytes sesgados (>= límite) se descartan sin colgarse
  let n = 0;
  assert.equal(tempPassword(() => (n++ < 3 ? new Uint8Array(12).fill(255) : new Uint8Array(12).fill(1))).length, 12);
});

// ---------- Panel de superadmin (demo + cola) ----------

async function boot(wrap?: (r: SuperRepo) => SuperRepo) {
  let r: SuperRepo = createSuperLocalRepo({ storage: mem(), now: () => NOW, password: () => 'Temp1234abcd' });
  if (wrap) r = wrap(r);
  S.superRepo.set(r);
  S.notices.set([]);
  await S.login('super@demo.test', 'demo');
  return r;
}

test('superadmin: solo entra el superadmin', async () => {
  const r = createSuperLocalRepo({ storage: mem(), now: () => NOW });
  S.superRepo.set(r);
  await assert.rejects(() => S.login('owner@demo.local', 'demo'), /incorrectos/);
  await S.login('super@demo.test', 'demo');
  assert.equal(get(S.tenants).length, 6);
  await S.logout();
  assert.equal(get(S.tenants).length, 0);
});

test('superadmin: cambiar plan y suspender se ve al instante y se confirma sin parpadeo', async () => {
  await boot();
  const t = get(S.tenants).find((x) => x.slug === 'demo')!;
  const seen: string[] = [];
  const off = S.tenants.subscribe((l) => { const x = l.find((y) => y.id === t.id)!; seen.push(`${x.plan}/${x.status}`); });
  seen.length = 0;
  S.updateTenant(t.id, { plan: 'pro' });
  S.updateTenant(t.id, { status: 'suspended', suspendedReason: 'Pago' });
  assert.equal(get(S.tenants).find((x) => x.id === t.id)!.status, 'suspended', 'instantáneo');
  assert.equal(get(S.sync).actions.length, 1, 'dos cambios = una petición');
  await S.settled();
  off();
  assert.ok(seen.every((s) => s === 'pro/suspended' || s === 'basic/active' || s === 'pro/active'), seen.join());
  assert.ok(!seen.slice(1).includes('basic/active'), 'nunca vuelve al valor viejo');
  const after = get(S.tenants).find((x) => x.id === t.id)!;
  assert.deepEqual([after.plan, after.status, after.suspendedReason], ['pro', 'suspended', 'Pago']);
  await S.loadAudit();
  const actions = get(S.audit).map((a) => a.action).sort();
  assert.deepEqual(actions, ['tenant.plan', 'tenant.suspend']);
});

test('superadmin: reactivar limpia el motivo y no hace peticiones si no cambia nada', async () => {
  let updates = 0;
  await boot((r) => ({ ...r, updateTenant: async (id, p) => { updates += 1; return r.updateTenant(id, p); } }));
  const luna = get(S.tenants).find((x) => x.slug === 'boutique-luna')!;
  S.updateTenant(luna.id, { status: 'suspended' }); // ya estaba suspendida
  S.updateTenant(luna.id, { plan: 'basic' }); // ya era básico
  assert.equal(get(S.sync).actions.length, 0);
  S.updateTenant(luna.id, { status: 'active' });
  assert.equal('suspendedReason' in get(S.tenants).find((x) => x.id === luna.id)!, false);
  await S.settled();
  assert.equal(updates, 1);
});

test('superadmin: si el servidor rechaza, vuelve atrás y avisa; sin internet espera', async () => {
  let mode: 'deny' | 'down' | 'ok' = 'deny';
  await boot((r) => ({ ...r, updateTenant: async (id, p) => { if (mode === 'deny') throw new RepoError('No tienes permiso para hacer eso.', 'forbidden'); if (mode === 'down') throw new RepoError('sin red', 'network'); return r.updateTenant(id, p); } }));
  const t = get(S.tenants)[0]!;
  const other = t.plan === 'basic' ? 'pro' : 'basic';
  S.updateTenant(t.id, { plan: other });
  assert.equal(get(S.tenants).find((x) => x.id === t.id)!.plan, other);
  await S.settled();
  assert.equal(get(S.tenants).find((x) => x.id === t.id)!.plan, t.plan, 'revertido');
  assert.ok(get(S.notices).some((n) => n.kind === 'error' && /permiso/.test(n.text)));
  mode = 'down';
  S.updateTenant(t.id, { plan: other });
  await S.settled();
  assert.equal(get(S.tenants).find((x) => x.id === t.id)!.plan, other, 'sigue visible mientras espera');
  assert.equal(get(S.sync).state, 'retrying');
  mode = 'ok';
  await S.settled(true);
  assert.equal(get(S.sync).actions.length, 0);
  assert.equal(get(S.tenants).find((x) => x.id === t.id)!.plan, other);
  await S.logout();
});

test('superadmin: crear tienda entra arriba de la lista y devuelve la contraseña temporal; repetida da error', async () => {
  await boot();
  const input = { name: 'Nueva Tienda', slug: 'nueva-tienda', plan: 'pro' as const, aiPlan: 'off' as const, ownerEmail: 'nueva@correo.test' };
  const c = await S.createTenant(input);
  assert.equal(c!.owner.password, 'Temp1234abcd');
  assert.equal(get(S.tenants)[0]!.slug, 'nueva-tienda');
  assert.equal(get(S.tenants).length, 7);
  assert.equal(await S.createTenant(input), null);
  assert.ok(get(S.notices).some((n) => /en uso/.test(n.text)));
  assert.equal(get(S.tenants).length, 7);
  assert.equal(await S.createTenant({ ...input, slug: 'admin' }), null);
  const pw = await S.resetOwnerPassword(c!.tenant.id);
  assert.equal(pw!.email, 'nueva@correo.test');
});

test('superadmin: archivar, restaurar, y eliminar solo archivadas escribiendo la dirección', async () => {
  await boot();
  const demo = get(S.tenants).find((x) => x.slug === 'demo')!;
  S.updateTenant(demo.id, { aiPlan: 'pro' });
  S.updateTenant(demo.id, { status: 'archived', suspendedReason: 'Cerró el negocio' });
  await S.settled();
  assert.equal(get(S.tenants).find((x) => x.id === demo.id)!.status, 'archived');
  assert.equal(get(S.tenants).find((x) => x.id === demo.id)!.aiPlan, 'pro');
  // Eliminar: no activa, dirección distinta, o con datos -> no borra
  const luna = get(S.tenants).find((x) => x.slug === 'boutique-luna')!;
  assert.equal(await S.deleteTenant(luna.id, 'boutique-luna'), false, 'suspendida: primero archivar');
  assert.equal(await S.deleteTenant(demo.id, 'otra'), false, 'dirección distinta');
  assert.equal(await S.deleteTenant(demo.id, 'demo'), false, 'tiene datos (pedidos recientes)');
  const vieja = get(S.tenants).find((x) => x.slug === 'vieja-tienda')!;
  assert.equal(await S.deleteTenant(vieja.id, 'vieja-tienda'), true);
  assert.ok(!get(S.tenants).some((x) => x.id === vieja.id));
  S.updateTenant(demo.id, { status: 'active' });
  await S.settled();
  assert.equal('suspendedReason' in get(S.tenants).find((x) => x.id === demo.id)!, false);
  await S.loadAudit();
  const acts = get(S.audit).map((a) => a.action);
  assert.ok(acts.includes('tenant.archive') && acts.includes('tenant.ai_plan') && acts.includes('tenant.reactivate'));
});
