import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleTeamAction, MAX_STAFF, type TeamDb, type TeamMember } from '../src/lib/server/team-api.ts';

const T = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000001';
const STAFF = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000002';
const OTHER = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000009';
const TOKEN = 'x'.repeat(30);

function fakeDb(extra: Partial<Record<string, any>> = {}) {
  const members: TeamMember[] = [
    { userId: OWNER, email: 'dueno@t.com', role: 'admin', createdAt: '2026-01-01' },
    { userId: STAFF, email: 'ana@t.com', role: 'staff', createdAt: '2026-01-02' },
  ];
  const users = new Map<string, string>([['dueno@t.com', OWNER], ['ana@t.com', STAFF], ['suelto@t.com', 'aaaaaaaa-aaaa-aaaa-aaaa-0000000000aa'], ['otra@tienda.com', OTHER]]);
  const log: string[] = [];
  let actor = OWNER;
  const db: TeamDb = {
    async userFromToken() { return actor ? { id: actor, email: 'x@x.com' } : null; },
    async isPlatformAdmin(id) { return id === 'platform'; },
    async isTenantAdmin(id, t) { return t === T && id === OWNER; },
    async listMembers() { return structuredClone(members); },
    async findUserIdByEmail(e) { return users.get(e) ?? null; },
    async hasAnyMembership(id) { return id === OTHER || members.some((m) => m.userId === id); },
    async createUser(e) { if (extra.failCreate) throw new Error('x'); const id = `bbbbbbbb-bbbb-bbbb-bbbb-${String(users.size).padStart(12, '0')}`; users.set(e, id); log.push('create'); return id; },
    async deleteUser() { log.push('deleteUser'); },
    async setPassword(id) { log.push(`pw:${id}`); },
    async addStaff(_t, id) { if (extra.failAdd) throw new Error('x'); const e = [...users].find(([, v]) => v === id)![0]; members.push({ userId: id, email: e, role: 'staff', createdAt: 'now' }); log.push('add'); },
    async removeStaff(_t, id) { const i = members.findIndex((m) => m.userId === id); if (i >= 0) members.splice(i, 1); log.push('remove'); },
  };
  return { db, members, log, as: (a: string) => (actor = a) };
}
const call = (db: TeamDb, body: object, auth: string | null = `Bearer ${TOKEN}`) => handleTeamAction(db, auth, { tenantId: T, ...body }, () => 'TEMPpass1234');

test('sin sesión 401; sin ser dueño 403; tienda inválida 422', async () => {
  const f = fakeDb();
  assert.equal((await call(f.db, { action: 'list' }, null)).status, 401);
  f.as(STAFF);
  assert.equal((await call(f.db, { action: 'list' })).status, 403);
  f.as(OWNER);
  assert.equal((await handleTeamAction(f.db, `Bearer ${TOKEN}`, { action: 'list', tenantId: 'x' })).status, 422);
  assert.equal((await call(f.db, { action: 'list' })).status, 200);
  f.as('platform');
  assert.equal((await call(f.db, { action: 'list' })).status, 200); // el superadmin también
});

test('añadir empleado nuevo: crea usuario, lo agrega y devuelve la contraseña temporal', async () => {
  const f = fakeDb();
  const r: any = await call(f.db, { action: 'add', email: ' Nuevo@T.com ' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.credentials, { email: 'nuevo@t.com', password: 'TEMPpass1234' });
  assert.equal(r.body.members.length, 3);
});

test('añadir: correo inválido, repetido, de otra tienda y cuenta suelta', async () => {
  const f = fakeDb();
  assert.equal((await call(f.db, { action: 'add', email: 'nada' })).status, 422);
  assert.equal((await call(f.db, { action: 'add', email: 'ana@t.com' })).status, 409);
  assert.equal((await call(f.db, { action: 'add', email: 'otra@tienda.com' })).status, 409);
  const r: any = await call(f.db, { action: 'add', email: 'suelto@t.com' }); // cuenta sin tienda: se reutiliza
  assert.equal(r.status, 200);
  assert.ok(f.log.some((l) => l.startsWith('pw:')));
  assert.ok(!f.log.includes('create'));
});

test('añadir: máximo de empleados y rollback si falla', async () => {
  const f = fakeDb();
  for (let i = 0; i < MAX_STAFF - 1; i++) f.members.push({ userId: `cccccccc-cccc-cccc-cccc-${String(i).padStart(12, '0')}`, email: `e${i}@t.com`, role: 'staff', createdAt: '' });
  assert.equal((await call(f.db, { action: 'add', email: 'uno@t.com' })).status, 409);
  const g = fakeDb({ failAdd: true });
  const r = await call(g.db, { action: 'add', email: 'nuevo@t.com' });
  assert.equal(r.status, 502);
  assert.ok(g.log.includes('deleteUser'));
});

test('quitar y restablecer solo empleados de esta tienda; no al dueño ni a desconocidos', async () => {
  const f = fakeDb();
  assert.equal((await call(f.db, { action: 'remove', userId: OWNER })).status, 403);
  assert.equal((await call(f.db, { action: 'reset-password', userId: OWNER })).status, 403);
  assert.equal((await call(f.db, { action: 'remove', userId: OTHER })).status, 404);
  const rp: any = await call(f.db, { action: 'reset-password', userId: STAFF });
  assert.equal(rp.body.credentials.email, 'ana@t.com');
  const rm: any = await call(f.db, { action: 'remove', userId: STAFF });
  assert.equal(rm.status, 200);
  assert.deepEqual(rm.body.members.map((m: any) => m.userId), [OWNER]);
  assert.equal((await call(f.db, { action: 'zzz', userId: OWNER })).status, 403);
});
