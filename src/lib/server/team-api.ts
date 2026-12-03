import { bearerToken, tempPassword } from './tenants-api.ts';

/**
 * EQUIPO DE LA TIENDA (servidor). Solo el dueño (admin) de la tienda, o el superadmin, puede usarlo.
 * Todo pasa por aquí porque crear usuarios y ver correos necesita la clave de servicio.
 *
 * Reglas:
 *  - Solo se gestionan empleados (role 'staff'); el dueño no se toca desde aquí.
 *  - Un correo que ya tiene cuenta en otra tienda NO se puede añadir (evita enlazar cuentas ajenas).
 *  - Máximo MAX_STAFF empleados por tienda.
 */

export const MAX_STAFF = 10;

export interface TeamMember { userId: string; email: string; role: 'admin' | 'staff'; createdAt: string }

export interface TeamDb {
  userFromToken(token: string): Promise<{ id: string; email: string } | null>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  /** ¿Es este usuario admin ACTIVO de la tienda? */
  isTenantAdmin(userId: string, tenantId: string): Promise<boolean>;
  listMembers(tenantId: string): Promise<TeamMember[]>;
  findUserIdByEmail(email: string): Promise<string | null>;
  /** ¿Tiene este usuario alguna membresía (en cualquier tienda)? */
  hasAnyMembership(userId: string): Promise<boolean>;
  createUser(email: string, password: string): Promise<string>;
  deleteUser(id: string): Promise<void>;
  setPassword(userId: string, password: string): Promise<void>;
  addStaff(tenantId: string, userId: string): Promise<void>;
  removeStaff(tenantId: string, userId: string): Promise<void>;
}

export type TeamResult =
  | { status: 200; body: { ok: true; members?: TeamMember[]; credentials?: { email: string; password: string } } }
  | { status: number; body: { ok: false; error: string; field?: string } };

const fail = (status: number, error: string, field?: string): TeamResult => ({ status, body: { ok: false, error, ...(field ? { field } : {}) } });
const UUID = /^[0-9a-f-]{32,36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function handleTeamAction(
  db: TeamDb,
  authorization: string | null | undefined,
  body: unknown,
  password: () => string = tempPassword,
): Promise<TeamResult> {
  const token = bearerToken(authorization);
  if (!token) return fail(401, 'Inicia sesión otra vez.');
  const user = await db.userFromToken(token);
  if (!user) return fail(401, 'Tu sesión expiró. Inicia sesión otra vez.');

  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const tenantId = typeof b.tenantId === 'string' && UUID.test(b.tenantId) ? b.tenantId : null;
  if (!tenantId) return fail(422, 'Tienda no válida.');
  if (!(await db.isTenantAdmin(user.id, tenantId)) && !(await db.isPlatformAdmin(user.id))) return fail(403, 'Solo el dueño de la tienda puede gestionar el equipo.');

  const members = await db.listMembers(tenantId);

  if (b.action === 'list') return { status: 200, body: { ok: true, members } };

  if (b.action === 'add') {
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!EMAIL.test(email) || email.length > 120) return fail(422, 'Escribe un correo válido.', 'email');
    if (members.filter((m) => m.role === 'staff').length >= MAX_STAFF) return fail(409, `Llegaste al máximo de ${MAX_STAFF} empleados.`);
    if (members.some((m) => m.email.toLowerCase() === email)) return fail(409, 'Ese correo ya está en tu equipo.', 'email');

    const temp = password();
    let userId = await db.findUserIdByEmail(email);
    let created = false;
    try {
      if (userId) {
        if (await db.hasAnyMembership(userId)) return fail(409, 'Ese correo ya tiene cuenta en la plataforma. Usa otro correo.', 'email');
        await db.setPassword(userId, temp); // cuenta suelta (de un empleado quitado): se le da una contraseña nueva
      } else {
        userId = await db.createUser(email, temp);
        created = true;
      }
      await db.addStaff(tenantId, userId);
    } catch (e) {
      console.error('[team] no se pudo añadir:', e);
      if (created && userId) await db.deleteUser(userId).catch((x) => console.error('[team] rollback falló:', x));
      return fail(502, 'No se pudo añadir al empleado. Inténtalo de nuevo.');
    }
    return { status: 200, body: { ok: true, members: await db.listMembers(tenantId), credentials: { email, password: temp } } };
  }

  // Las demás acciones apuntan a un empleado de ESTA tienda.
  const target = typeof b.userId === 'string' && UUID.test(b.userId) ? members.find((m) => m.userId === b.userId) : undefined;
  if (!target) return fail(404, 'Ese empleado ya no está en tu equipo.');
  if (target.role !== 'staff') return fail(403, 'Solo se pueden gestionar empleados, no al dueño.');

  if (b.action === 'remove') {
    try {
      await db.removeStaff(tenantId, target.userId);
    } catch (e) {
      console.error('[team] no se pudo quitar:', e);
      return fail(502, 'No se pudo quitar al empleado. Inténtalo de nuevo.');
    }
    return { status: 200, body: { ok: true, members: members.filter((m) => m.userId !== target.userId) } };
  }

  if (b.action === 'reset-password') {
    const temp = password();
    try {
      await db.setPassword(target.userId, temp);
    } catch (e) {
      console.error('[team] no se pudo restablecer:', e);
      return fail(502, 'No se pudo restablecer la contraseña. Inténtalo de nuevo.');
    }
    return { status: 200, body: { ok: true, credentials: { email: target.email, password: temp } } };
  }

  return fail(422, 'Acción desconocida.');
}
